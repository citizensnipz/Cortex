import { DatabaseSync } from "node:sqlite";
import { lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { openCatalog, type Catalog, type GlobalEntry } from "./catalog.js";
import { sqliteRevisions, type RevisionStore } from "./persistence.js";

const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/);
const globalCatalog = z.array(z.object({
  id: identifier, subject: z.string().min(1).max(256), content: z.string().max(8192)
}).strict()).max(256);

export interface Context {
  project: string;
  agent: string;
  session: string;
  admin: boolean;
  repositories: ReadonlyArray<string>;
  globals: ReadonlyArray<{id:string; subject:string; content:string}>;
  catalog: Catalog;
  catalogEntries(asOf?: string): ReadonlyArray<GlobalEntry>;
  revisions: RevisionStore;
  transaction<T>(write: boolean, operation: () => T): T;
  close(): void;
  now(): string;
  event(kind:string, id:string, revision:number, value:unknown): void;
}

// Best effort rejection before any persistence. Applications must select and redact inputs.
export function screen(value: unknown): void {
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text) > 131072) throw new Error("Input exceeds 128 KiB");
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[A-Za-z0-9_-]{16,}|\bAKIA[A-Z0-9]{16}|\bBearer\s+[\w.+/=-]{8,}|:\/\/[^\s/:"]+:[^\s/@"]+@/i.test(text) ||
      /"(?:password|passwd|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|private[_-]?key)"\s*:/i.test(text))
    throw new Error("Possible credential in input. Remove sensitive material before recording.");
}

// Inspect existing ancestors before creating directories. Git worktrees may use a .git file.
function requirePrivateStateLocation(dir: string): void {
  let current = dir;
  while (true) {
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw new Error("State directory path must contain only directories");
    if (info) {
      const marker = join(current, ".git");
      const git = lstatSync(marker, { throwIfNoEntry: false });
      const bare = lstatSync(join(current, "HEAD"), { throwIfNoEntry: false })
        && lstatSync(join(current, "objects"), { throwIfNoEntry: false })
        && lstatSync(join(current, "refs"), { throwIfNoEntry: false });
      if (bare || (git && (!git.isDirectory() || lstatSync(join(marker, "HEAD"), { throwIfNoEntry: false })))) {
        throw new Error("Store context outside Git repositories");
      }
    }
    const parent = dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

export function openStore(env: NodeJS.ProcessEnv): Context {
  const project = identifier.parse(env.CORTEX_PROJECT);
  const agent = identifier.parse(env.CORTEX_AGENT);
  const session = identifier.parse(env.CORTEX_SESSION ?? randomUUID());
  const base = env.CORTEX_STATE_DIR;
  if (!base || !isAbsolute(base)) throw new Error("Set CORTEX_STATE_DIR to a private absolute directory outside source control");
  const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
  const dir = resolve(base);
  if (dir === root || dir.startsWith(root + "/")) throw new Error("Store context outside the Cortex checkout");
  requirePrivateStateLocation(dir);
  mkdirSync(dir, { recursive:true, mode:0o700 });
  const stat = lstatSync(dir);
  if (realpathSync(dir) !== dir || stat.uid !== process.getuid?.() || (stat.mode & 0o077))
    throw new Error("State directory must be owner-only (0700) with no redirected path");
  const repos = z.array(z.string().min(1).max(256)).max(256).parse(JSON.parse(env.CORTEX_REPOSITORIES ?? "[]"));
  let globals: Context["globals"] = [];
  if (env.CORTEX_GLOBAL_CATALOG) {
    const data = JSON.parse(readFileSync(env.CORTEX_GLOBAL_CATALOG, "utf8"));
    screen(data);
    globals = globalCatalog.parse(data);
    if (new Set(globals.map(g => g.id)).size !== globals.length) throw new Error("Duplicate global catalog id");
  }
  const databasePath = join(dir, project + ".sqlite");
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const file = lstatSync(databasePath + suffix, { throwIfNoEntry:false });
    if (file && (!file.isFile() || file.nlink !== 1)) throw new Error("Unexpected database file type");
  }
  const db = new DatabaseSync(databasePath);
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    const version = db.prepare("PRAGMA user_version").get()!.user_version;
    if (version !== 0 && version !== 1) throw new Error("Unsupported database schema version");
    db.exec(`CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
      at TEXT NOT NULL, agent TEXT NOT NULL, session TEXT NOT NULL, payload TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'immutable history'); END;
      CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'immutable history'); END;`);
    const revisions = sqliteRevisions(db);
    db.exec("PRAGMA user_version=1; COMMIT");

    const catalog = openCatalog(dir);
    const ctx: Context = {
      project,agent,session, repositories:repos, globals, admin: env.CORTEX_ADMIN === "1", revisions, catalog,
      catalogEntries: asOf => catalog.entries(asOf),
      close() {
        try { catalog.close(); } finally { db.close(); }
      },
      transaction(write, operation) {
        db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
        try {
          const result = operation();
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
      now: () => new Date().toISOString(),
      event(kind,id,revision,value) {
        db.prepare("INSERT INTO events(kind, id, revision, at, agent, session, payload) VALUES(?,?,?,?,?,?,?)")
          .run(kind,id,revision,ctx.now(),agent,session,JSON.stringify(value));
      }
    };
    return ctx;
  } catch (error) {
    db.close();
    throw error;
  }
}

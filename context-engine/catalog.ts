import { DatabaseSync } from "node:sqlite";
import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { visibleNodes } from "./nodes.js";
import type { Context } from "./store.js";

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/);
const instant = z
  .string()
  .datetime({ offset: true })
  .transform((s) => new Date(s).toISOString());
const citation = z.string().trim().min(1).max(1024);
const citations = z.array(citation).min(1).max(16);
const publish = z
  .object({
    taskId: z.string().min(1).max(256),
    sourceNodeId: z.string().uuid(),
    sourceRevision: z.number().int().positive(),
    globalId: id,
    expectedRevision: z.number().int().nonnegative(),
    subject: z.string().trim().min(1).max(256),
    content: z.string().trim().min(1).max(8192),
    evidence: citations,
    validUntil: instant.optional(),
  })
  .strict();
const retire = z
  .object({
    globalId: id,
    expectedRevision: z.number().int().positive(),
    reason: citation,
    evidence: citations,
  })
  .strict();
const inspect = z
  .object({
    globalId: id,
    afterRevision: z.number().int().nonnegative().default(0),
    asOf: instant.optional(),
    limit: z.number().int().min(1).max(50).default(10),
  })
  .strict();

export interface GlobalEntry {
  schemaVersion: 1;
  id: string;
  revision: number;
  scope: "global";
  category: string;
  nodeType: string;
  subject: string;
  content: string;
  authority: "agent" | "user";
  sourceAuthority?: "agent" | "user";
  evidence: string[];
  verification: "verified" | "invalidated";
  validFrom: string | null;
  validUntil: string | null;
  createdAt: string;
  updatedAt: string;
  reason?: string;
}
type Audit = {
  project: string;
  agent: string;
  session: string;
  sourceNodeId?: string;
  sourceRevision?: number;
  taskId?: string;
};
type BuildRevision = (previous: GlobalEntry | undefined) => GlobalEntry;
export interface Catalog {
  entries(asOf?: string): GlobalEntry[];
  history(
    id: string,
    asOf: string | undefined,
    afterRevision: number,
    limit: number,
  ): GlobalEntry[];
  change(
    id: string,
    expected: number,
    audit: Audit,
    build: BuildRevision,
  ): GlobalEntry;
  close(): void;
}
const endOfTime = "9999-12-31T23:59:59.999Z";
function decode(row: Record<string, unknown>): GlobalEntry {
  const entry = JSON.parse(String(row.body)) as GlobalEntry;
  return { ...entry, sourceAuthority: entry.sourceAuthority ?? entry.authority, authority: "agent" };
}

/** A trusted state directory denotes one instance and can hold several isolated projects. */
export function openCatalog(stateDir: string): Catalog {
  const dir = lstatSync(stateDir);
  if (
    !isAbsolute(stateDir) ||
    !dir.isDirectory() ||
    realpathSync(stateDir) !== stateDir ||
    dir.uid !== process.getuid?.() ||
    (dir.mode & 0o077) !== 0
  )
    throw Error("Catalog requires a private owned state directory");
  const filename = join(stateDir, ".instance-global.sqlite");
  for (const suffix of ["", "-shm", "-wal", "-journal"]) {
    const f = lstatSync(filename + suffix, { throwIfNoEntry: false });
    if (f && (!f.isFile() || f.nlink !== 1))
      throw Error("Unexpected catalog file type");
  }
  const db = new DatabaseSync(filename);
  try {
    db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE",
    );
    const version = db.prepare("PRAGMA user_version").get()!.user_version;
    if (version !== 0 && version !== 1)
      throw Error("Unsupported catalog schema version");
    db.exec(`CREATE TABLE IF NOT EXISTS global_revisions (
      id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), at TEXT NOT NULL,
      body TEXT NOT NULL CHECK(json_valid(body)), audit TEXT NOT NULL CHECK(json_valid(audit)),
      PRIMARY KEY(id,revision)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS global_no_update BEFORE UPDATE ON global_revisions
      BEGIN SELECT RAISE(ABORT,'Immutable catalog revision'); END;
    CREATE TRIGGER IF NOT EXISTS global_no_delete BEFORE DELETE ON global_revisions
      BEGIN SELECT RAISE(ABORT,'Immutable catalog revision'); END;
    PRAGMA user_version=1; COMMIT;`);
  } catch (err) {
    db.close();
    throw err;
  }
  return {
    entries(asOf) {
      return db
        .prepare(
          `SELECT body FROM (
        SELECT body,row_number() OVER(PARTITION BY id ORDER BY revision DESC) AS rank
        FROM global_revisions WHERE at<=?
      ) WHERE rank=1`,
        )
        .all(asOf ?? endOfTime)
        .map(decode);
    },
    history(id, asOf, afterRevision, limit) {
      return db
        .prepare(
          "SELECT body FROM global_revisions WHERE id=? AND at<=? AND revision>? ORDER BY revision LIMIT ?",
        )
        .all(id, asOf ?? endOfTime, afterRevision, limit)
        .map(decode);
    },
    change(id, expected, audit, build) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const row = db
          .prepare(
            "SELECT body FROM global_revisions WHERE id=? ORDER BY revision DESC LIMIT 1",
          )
          .get(id);
        const previous = row ? decode(row) : undefined;
        if ((previous?.revision ?? 0) !== expected)
          throw Error("Catalog revision conflict");
        if (previous?.verification === "invalidated")
          throw Error("Catalog entry is terminal");
        const value = build(previous);
        db.prepare(
          "INSERT INTO global_revisions (id,revision,at,body,audit) VALUES(?,?,?,?,?)",
        ).run(
          id,
          value.revision,
          value.updatedAt,
          JSON.stringify(value),
          JSON.stringify(audit),
        );
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => db.close(),
  };
}

export function createCatalogTools(
  catalog: Catalog,
  allowGlobalWrites = false,
) {
  function steward(ctx: Context) {
    if (!ctx.admin || !allowGlobalWrites)
      throw Error("Instance catalog steward authorization required");
  }
  return {
    context_publish_global: {
      description:
        "Instance steward publishes an independently curated, instance-visible synthesis of one verified source. Supply expectedRevision 0 to create.",
      schema: publish,
      run(ctx: Context, i: z.infer<typeof publish>) {
        steward(ctx);
        const source = visibleNodes(ctx, i.taskId).find(
          (n) => n.id === i.sourceNodeId,
        );
        if (
          !source ||
          source.verification !== "verified" ||
          source.revision !== i.sourceRevision ||
          !source.evidence.length
        )
          throw Error("Verified source revision unavailable");
        const now = ctx.now();
        if (
          (source.validFrom && source.validFrom > now) ||
          (source.validUntil && source.validUntil <= now)
        )
          throw Error("Source outside validity interval");
        const until = i.validUntil ?? source.validUntil;
        if (
          until &&
          (until <= now || (source.validUntil && until > source.validUntil))
        )
          throw Error("Catalog validity exceeds source validity");
        const audit = {
          project: ctx.project,
          agent: ctx.agent,
          session: ctx.session,
          taskId: i.taskId,
          sourceNodeId: source.id,
          sourceRevision: source.revision,
        };
        return catalog.change(
          i.globalId,
          i.expectedRevision,
          audit,
          (previous) => ({
            schemaVersion: 1,
            id: i.globalId,
            scope: "global",
            revision: (previous?.revision ?? 0) + 1,
            category: source.category,
            nodeType: source.nodeType,
            // The steward authors a new synthesis; source authority is provenance only.
            authority: "agent",
            sourceAuthority: source.authority,
            verification: "verified",
            evidence: i.evidence,
            subject: i.subject,
            content: i.content,
            validFrom: now,
            validUntil: until,
            createdAt: previous?.createdAt ?? now,
            updatedAt: now,
          }),
        );
      },
    },
    context_invalidate_global: {
      description:
        "Instance steward retires a public catalog entry and preserves its history.",
      schema: retire,
      run(ctx: Context, i: z.infer<typeof retire>) {
        steward(ctx);
        return catalog.change(
          i.globalId,
          i.expectedRevision,
          { project: ctx.project, agent: ctx.agent, session: ctx.session },
          (previous) => {
            if (!previous) throw Error("Catalog entry unavailable");
            return {
              ...previous,
              revision: previous.revision + 1,
              updatedAt: ctx.now(),
              verification: "invalidated",
              reason: i.reason,
              evidence: i.evidence,
            };
          },
        );
      },
    },
    context_global_history: {
      description:
        "Inspect published global revisions at a timestamp. Private source lineage stays in the operator audit log.",
      schema: inspect,
      run(_ctx: Context, i: z.infer<typeof inspect>) {
        return {
          revisions: catalog.history(
            i.globalId,
            i.asOf,
            i.afterRevision,
            i.limit,
          ),
        };
      },
    },
  };
}

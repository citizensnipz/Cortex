import type { DatabaseSync } from "node:sqlite";
import type { ContextEdge, ContextNode } from "./nodes.js";
import type { Task } from "./tasks.js";

/** Append-only snapshots for a single project. All writes join the caller's transaction. */
export interface RevisionStore {
  appendTask(task: Task): void;
  taskAt(id: string, asOf?: string): Task | undefined;
  taskHistory(id: string, before: number, limit: number, assignedAgent?: string): Task[];
  appendNode(node: ContextNode, at: string): void;
  nodesAt(asOf?: string): ContextNode[];
  nodeHistory(id: string, after: number, through: number): ContextNode[];
  appendEdge(edge: ContextEdge, at: string): void;
  edgesAt(asOf?: string): ContextEdge[];
}
function initTasks(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS task_revisions (
      task_id TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK(revision > 0),
      at TEXT NOT NULL,
      snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
      PRIMARY KEY(task_id, revision)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS task_no_update BEFORE UPDATE ON task_revisions
    BEGIN SELECT RAISE(ABORT, 'Immutable task revision'); END;
    CREATE TRIGGER IF NOT EXISTS task_no_delete BEFORE DELETE ON task_revisions
    BEGIN SELECT RAISE(ABORT, 'Immutable task revision'); END;
  `);
}

function initNodes(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS node_revisions (
    id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0), at TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)),
    PRIMARY KEY(id,revision)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS edge_revisions (
    id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0), at TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)),
    PRIMARY KEY(id,revision)
  ) STRICT;`);
  for (const table of ["node_revisions", "edge_revisions"]) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_immutable_update BEFORE UPDATE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'Immutable context revision'); END;
      CREATE TRIGGER IF NOT EXISTS ${table}_immutable_delete BEFORE DELETE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'Immutable context revision'); END;`);
  }
}

export function sqliteRevisions(db: DatabaseSync): RevisionStore {
  initTasks(db);
  initNodes(db);

  function snapshots<T>(table: "node_revisions" | "edge_revisions", at?: string): T[] {
    const rows = db.prepare(`SELECT body FROM (
      SELECT body, row_number() OVER (PARTITION BY id ORDER BY revision DESC) AS rank
      FROM ${table} WHERE at <= ?
    ) WHERE rank=1`).all(at ?? "9999-12-31T23:59:59.999Z");
    return rows.map(row => JSON.parse(String(row.body)) as T);
  }

  function append(table: "node_revisions" | "edge_revisions", value: ContextNode | ContextEdge, at: string) {
    db.prepare(`INSERT INTO ${table}(id,revision,at,body) VALUES(?,?,?,?)`)
      .run(value.id, value.revision, at, JSON.stringify(value));
  }

  return {
    taskAt(id, asOf) {
      const row = asOf === undefined
        ? db.prepare("SELECT snapshot FROM task_revisions WHERE task_id=? ORDER BY revision DESC LIMIT 1").get(id)
        : db.prepare("SELECT snapshot FROM task_revisions WHERE task_id=? AND at<=? ORDER BY revision DESC LIMIT 1")
          .get(id, new Date(asOf).toISOString());
      return row && JSON.parse(String(row.snapshot)) as Task;
    },
    taskHistory(id, before, limit, assignedAgent) {
      const rows = db.prepare(`SELECT snapshot FROM task_revisions
        WHERE task_id=? AND revision<? AND (? IS NULL OR EXISTS
          (SELECT 1 FROM json_each(snapshot, '$.assignedAgents') WHERE value=?))
        ORDER BY revision DESC LIMIT ?`)
        .all(id, before, assignedAgent ?? null, assignedAgent ?? null, limit);
      return rows.map(row => JSON.parse(String(row.snapshot)) as Task);
    },
    appendTask(task) {
      db.prepare("INSERT INTO task_revisions(task_id,revision,at,snapshot) VALUES(?,?,?,?)")
        .run(task.id, task.revision, task.updatedAt, JSON.stringify(task));
    },
    nodesAt: at => snapshots<ContextNode>("node_revisions", at),
    edgesAt: at => snapshots<ContextEdge>("edge_revisions", at),
    appendNode: (node, at) => append("node_revisions", node, at),
    appendEdge: (edge, at) => append("edge_revisions", edge, at),
    nodeHistory(id, after, through) {
      return db.prepare("SELECT body FROM node_revisions WHERE id=? AND revision>? AND revision<=? ORDER BY revision")
        .all(id, after, through).map(row => JSON.parse(String(row.body)) as ContextNode);
    },
  };
}

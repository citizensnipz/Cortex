// Versioned knowledge and graph edges for one trusted project database.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Context } from "./store.js";
import { taskAccess, taskView } from "./tasks.js";

const id = z.string().trim().min(1).max(200);
const text = z.string().trim().min(1).max(4096);
const strings = z.array(text).max(100);
const instant = z
  .string()
  .datetime({ offset: true })
  .transform((s) => new Date(s).toISOString());
const scope = z.enum(["project", "repository", "task", "agent"]);
const category = z.enum(["working", "episodic", "semantic", "procedural"]);
const nodeType = z.enum([
  "objective",
  "constraint",
  "definition",
  "decision",
  "observation",
  "hypothesis",
  "failure",
  "solution",
  "dependency",
  "procedure",
  "checkpoint",
]);
const edgeType = z.enum([
  "depends_on",
  "contradicts",
  "supersedes",
  "caused_by",
  "resolved_by",
  "constrains",
  "derived_from",
  "applies_to",
  "validates",
  "related_to",
]);
const revision = z.number().int().positive();
const references = {
  repositories: strings.default([]),
  branches: strings.default([]),
  commits: strings.default([]),
  files: strings.default([]),
  symbols: strings.default([]),
};
const nodeInput = z
  .object({
    taskId: id,
    category,
    nodeType,
    subject: text,
    content: z.record(z.unknown()),
    metadata: z.record(z.unknown()).default({}),
    scope: scope.default("task"),
    scopeId: id.optional(),
    authority: z.enum(["agent", "user"]).default("agent"),
    provenance: strings.min(1),
    evidence: strings.default([]),
    sharedWithTasks: z.array(id).max(100).default([]),
    inheritToChildren: z.boolean().default(false),
    validFrom: instant.nullable().default(null),
    validUntil: instant.nullable().default(null),
    ...references,
  })
  .strict();
type NodeInput = z.infer<typeof nodeInput>;
export type ContextNode = Omit<NodeInput, "taskId" | "scopeId"> & {
  schemaVersion: 1;
  id: string;
  project: string;
  scopeId: string;
  revision: number;
  verification:
    | "proposed"
    | "verified"
    | "disputed"
    | "superseded"
    | "invalidated";
  originatingAgent: string;
  originatingTask: string;
  originatingSession: string;
  createdAt: string;
  updatedAt: string;
  lastEditor: string;
  reason?: string;
};
export type ContextEdge = {
  id: string;
  from: string;
  to: string;
  type: z.infer<typeof edgeType>;
  createdAt: string;
  endedAt: string | null;
  originatingAgent: string;
  originatingSession: string;
  evidence: string[];
  revision: number;
};
function view(ctx: Context, taskId: string, at?: string) {
  const task = taskView(ctx, taskId, at);
  const ancestors = new Set<string>();
  let parent = task.parentTask;
  while (parent && !ancestors.has(parent) && taskAccess(ctx, parent)) {
    try {
      const ancestor = taskView(ctx, parent, at);
      ancestors.add(parent);
      parent = ancestor.parentTask;
    } catch {
      break;
    }
  }
  return (n: ContextNode): boolean => {
    if (n.project !== ctx.project) return false;
    if (
      !ctx.admin &&
      n.repositories.some((repo) => !ctx.repositories.includes(repo))
    )
      return false;
    if (
      !ctx.admin &&
      n.scope === "repository" &&
      !ctx.repositories.includes(n.scopeId)
    )
      return false;
    if (n.sharedWithTasks.includes(taskId)) return true;
    switch (n.scope) {
      case "project":
        return n.scopeId === ctx.project;
      case "agent":
        return n.scopeId === ctx.agent;
      case "repository":
        return task.repositories.includes(n.scopeId);
      case "task":
        return (
          n.scopeId === taskId ||
          (n.inheritToChildren && ancestors.has(n.scopeId))
        );
    }
  };
}
export function visibleNodes(
  ctx: Context,
  taskId: string,
  asOf?: string,
): ContextNode[] {
  const currentView = view(ctx, taskId);
  const current = ctx.revisions.nodesAt().filter(
    currentView,
  );
  if (!asOf) return current;
  const allowed = new Set(current.map((n) => n.id));
  const previousView = view(ctx, taskId, asOf);
  return ctx.revisions.nodesAt(asOf).filter(
    (n) => allowed.has(n.id) && previousView(n),
  );
}
export function visibleEdges(
  ctx: Context,
  taskId: string,
  asOf?: string,
): ContextEdge[] {
  const ids = new Set(visibleNodes(ctx, taskId, asOf).map((n) => n.id));
  return ctx.revisions.edgesAt(asOf).filter(
    (e) => !e.endedAt && ids.has(e.from) && ids.has(e.to),
  );
}
function next(
  ctx: Context,
  n: ContextNode,
  changes: Partial<ContextNode>,
  event: string,
) {
  const updated = {
    ...n,
    ...changes,
    revision: n.revision + 1,
    updatedAt: ctx.now(),
    lastEditor: ctx.agent,
  };
  ctx.revisions.appendNode(updated, updated.updatedAt);
  ctx.event(event, updated.id, updated.revision, updated);
  return updated;
}
function writable(ctx: Context, n: ContextNode, expected: number) {
  if (
    !ctx.admin &&
    (n.originatingAgent !== ctx.agent || n.authority === "user")
  )
    throw Error("Node edit requires its author or a steward");
  if (expected !== n.revision) throw Error("Revision conflict");
  if (n.verification === "superseded" || n.verification === "invalidated")
    throw Error("Node is terminal; record a successor");
}
function lookup(ctx: Context, taskId: string, nodeId: string) {
  const node = visibleNodes(ctx, taskId).find((n) => n.id === nodeId);
  if (!node) throw Error("Node unavailable in this task");
  return node;
}
function scopeFor(
  ctx: Context,
  taskId: string,
  kind: NodeInput["scope"],
  requested?: string,
) {
  const task = taskView(ctx, taskId);
  const value =
    requested ??
    { project: ctx.project, task: taskId, agent: ctx.agent, repository: "" }[
      kind
    ];
  if (
    (kind === "project" && value !== ctx.project) ||
    (kind === "repository" && !task.repositories.includes(value)) ||
    (kind === "task" && value !== taskId) ||
    (kind === "agent" && value !== ctx.agent)
  )
    throw Error("Scope unavailable");
  return value;
}
function record(ctx: Context, input: NodeInput) {
  const { taskId, ...fields } = input;
  const scopeId = scopeFor(ctx, taskId, input.scope, input.scopeId);
  if (
    !ctx.admin &&
    input.repositories.some((repo) => !ctx.repositories.includes(repo))
  )
    throw Error("Repository unavailable");
  if (input.authority === "user" && (!ctx.admin || !input.evidence.length))
    throw Error("User authority requires a steward and evidence");
  if (!ctx.admin && (input.scope === "repository" || input.scope === "project"))
    throw Error("Broad scope requires a steward");
  if (input.sharedWithTasks.some((id) => !taskAccess(ctx, id)))
    throw Error("Share target unavailable");
  if (
    input.validFrom &&
    input.validUntil &&
    input.validUntil <= input.validFrom
  )
    throw Error("Empty validity interval");
  const now = ctx.now();
  const node: ContextNode = {
    ...fields,
    id: randomUUID(),
    scopeId,
    revision: 1,
    schemaVersion: 1,
    project: ctx.project,
    verification: "proposed",
    originatingAgent: ctx.agent,
    originatingSession: ctx.session,
    originatingTask: taskId,
    createdAt: now,
    updatedAt: now,
    lastEditor: ctx.agent,
  };
  ctx.revisions.appendNode(node, now);
  ctx.event("node.record", node.id, node.revision, node);
  return node;
}
const modify = {
  taskId: id,
  nodeId: id,
  expectedRevision: revision,
  reason: text,
};
const validateSchema = z
  .object({
    ...modify,
    status: z.enum(["verified", "disputed"]),
    evidence: strings.min(1),
  })
  .strict();
function validate(ctx: Context, i: z.infer<typeof validateSchema>) {
  if (!ctx.admin) throw Error("Validation requires a steward");
  const n = lookup(ctx, i.taskId, i.nodeId);
  writable(ctx, n, i.expectedRevision);
  return next(
    ctx,
    n,
    {
      verification: i.status,
      evidence: [...new Set([...n.evidence, ...i.evidence])],
      reason: i.reason,
    },
    "node.validate",
  );
}
const invalidateSchema = z
  .object({ ...modify, evidence: strings.min(1) })
  .strict();
function invalidate(ctx: Context, i: z.infer<typeof invalidateSchema>) {
  const n = lookup(ctx, i.taskId, i.nodeId);
  writable(ctx, n, i.expectedRevision);
  if (n.verification === "verified" && !ctx.admin)
    throw Error("Invalidating verified knowledge requires a steward");
  return next(
    ctx,
    n,
    {
      verification: "invalidated",
      reason: i.reason,
      evidence: [...new Set([...n.evidence, ...i.evidence])],
    },
    "node.invalidate",
  );
}
const promoteSchema = z
  .object({
    ...modify,
    scope: z.enum(["task", "repository", "project"]),
    scopeId: id.optional(),
  })
  .strict();
function promote(ctx: Context, i: z.infer<typeof promoteSchema>) {
  if (!ctx.admin) throw Error("Promotion requires a steward");
  const n = lookup(ctx, i.taskId, i.nodeId);
  writable(ctx, n, i.expectedRevision);
  if (n.verification !== "verified" || !n.evidence.length)
    throw Error("Promotion requires verified evidence");
  const ranks = { agent: 0, task: 1, repository: 2, project: 3 };
  if (ranks[i.scope] <= ranks[n.scope])
    throw Error("Promotion requires a broader scope");
  const id = scopeFor(ctx, i.taskId, i.scope, i.scopeId);
  return next(
    ctx,
    n,
    { scope: i.scope, scopeId: id, reason: i.reason },
    "node.promote",
  );
}
const relateSchema = z
  .object({
    taskId: id,
    from: id,
    to: id,
    type: edgeType,
    expectedFromRevision: revision,
    expectedToRevision: revision,
    evidence: strings.min(1),
    action: z.enum(["add", "end"]).default("add"),
  })
  .strict();
function relate(ctx: Context, i: z.infer<typeof relateSchema>) {
  if (i.from === i.to) throw Error("Self edges are unsupported");
  const a = lookup(ctx, i.taskId, i.from),
    b = lookup(ctx, i.taskId, i.to);
  writable(ctx, a, i.expectedFromRevision);
  if (b.revision !== i.expectedToRevision)
    throw Error("Target revision conflict");
  if (i.type === "validates" && !ctx.admin)
    throw Error("Validation edges require a steward");
  if (i.type === "supersedes") {
    if (!ctx.admin || i.action === "end" || a.verification !== "verified")
      throw Error(
        "Supersession requires a verified successor and a steward; it is final",
      );
    writable(ctx, b, i.expectedToRevision);
  }
  const previous = visibleEdges(ctx, i.taskId).find(
    (e) => e.from === a.id && e.to === b.id && e.type === i.type,
  );
  const now = ctx.now();
  let edge: ContextEdge;
  if (i.action === "end") {
    if (!previous) throw Error("Active edge unavailable");
    edge = {
      ...previous,
      revision: previous.revision + 1,
      endedAt: now,
      evidence: [...new Set([...previous.evidence, ...i.evidence])],
    };
  } else {
    if (previous) throw Error("Edge already exists");
    edge = {
      id: randomUUID(),
      from: a.id,
      to: b.id,
      type: i.type,
      revision: 1,
      createdAt: now,
      endedAt: null,
      originatingAgent: ctx.agent,
      originatingSession: ctx.session,
      evidence: i.evidence,
    };
  }
  ctx.revisions.appendEdge(edge, now);
  ctx.event("edge." + i.action, edge.id, edge.revision, edge);
  const source = next(ctx, a, {}, "node.relate");
  const target =
    i.type === "supersedes"
      ? next(
          ctx,
          b,
          { verification: "superseded", reason: "Superseded by " + a.id },
          "node.supersede",
        )
      : b;
  return { edge, fromRevision: source.revision, toRevision: target.revision };
}
const historySchema = z
  .object({
    taskId: id,
    nodeId: id,
    asOf: instant.optional(),
    afterRevision: z.number().int().nonnegative().default(0),
    limit: z.number().int().min(1).max(100).default(20),
  })
  .strict();
function history(ctx: Context, i: z.infer<typeof historySchema>) {
  const n = visibleNodes(ctx, i.taskId, i.asOf).find((n) => n.id === i.nodeId);
  if (!n) throw Error("Node unavailable in this task");
  const check = view(ctx, i.taskId, i.asOf);
  const revisions = ctx.revisions.nodeHistory(n.id, i.afterRevision, n.revision)
    .filter(check)
    .slice(0, i.limit);
  return {
    node: n,
    revisions,
    activeEdges: visibleEdges(ctx, i.taskId, i.asOf).filter(
      (e) => e.from === n.id || e.to === n.id,
    ),
  };
}
export const nodeTools = {
  context_record: {
    description:
      "Record proposed knowledge with scope and provenance. For delegated findings, record in the assigned child task. Each sharedWithTasks target requires separate task access.",
    schema: nodeInput,
    run: record,
  },
  context_validate: {
    description: "Steward records evidence-backed verification or dispute.",
    schema: validateSchema,
    run: validate,
  },
  context_invalidate: {
    description: "Retire a visible node with evidence.",
    schema: invalidateSchema,
    run: invalidate,
  },
  context_promote: {
    description:
      "Steward promotes verified knowledge within the bound project.",
    schema: promoteSchema,
    run: promote,
  },
  context_relate: {
    description:
      "Add or end a typed directed relationship; supersedes retires the target.",
    schema: relateSchema,
    run: relate,
  },
  context_history: {
    description: "Inspect authorized node revisions and edges at a timestamp.",
    schema: historySchema,
    run: history,
  },
};

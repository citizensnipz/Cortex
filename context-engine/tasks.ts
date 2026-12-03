import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Context } from "./store.js";
import { visibleNodes } from "./nodes.js";

const id = z.string().trim().min(1).max(256);
const text = z.string().trim().min(1).max(4096);
const ids = z.array(id).max(128);
const notes = z.array(text).max(128);
const commits = z.record(id, id);
const revision = z.number().int().positive();
const activeStatus = z.enum(["active", "blocked"]);
const state = z.record(z.unknown());

const beginInput = z.object({
  taskId: id.optional(),
  objective: text.optional(),
  acceptanceCriteria: notes.optional(),
  repositories: ids.optional(),
  parentTask: id.optional(),
  relatedTasks: ids.optional(),
  assignedAgents: ids.optional(),
  startingCommits: commits.optional(),
}).strict();

const checkpointInput = z.object({
  taskId: id, expectedRevision: revision, note: text,
  state: state.optional(), status: activeStatus.optional(), nodeIds: ids.optional(),
  relatedTasks: ids.optional(), constraints: notes.optional(), dependencies: notes.optional(),
  questions: notes.optional(), hypotheses: notes.optional(), assignedAgents: ids.optional(),
}).strict();

const completeInput = z.object({
  taskId: id, expectedRevision: revision, summary: text, resultingCommits: commits.optional(),
  nodeIds: ids.optional(),
}).strict();

const historyInput = z.object({
  taskId: id, beforeRevision: revision.optional(), limit: z.number().int().min(1).max(50).default(10),
}).strict();

export interface Task {
  schemaVersion: 1;
  id: string;
  revision: number;
  project: string;
  parentTask: string | null;
  relatedTasks: string[];
  repositories: string[];
  objective: string;
  acceptanceCriteria: string[];
  status: "active" | "blocked" | "completed";
  assignedAgents: string[];
  sessions: string[];
  nodeIds: string[];
  startingCommits: Record<string, string>;
  resultingCommits: Record<string, string>;
  constraints: string[];
  dependencies: string[];
  questions: string[];
  hypotheses: string[];
  checkpoint: { note: string; state: Record<string, unknown> } | null;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

function allowed(ctx: Context, task: Task): boolean {
  return task.project === ctx.project && (ctx.admin || (
    task.assignedAgents.includes(ctx.agent) && task.repositories.every(repo => ctx.repositories.includes(repo))
  ));
}

export function taskAccess(ctx: Context, taskId: string): boolean {
  const task = ctx.revisions.taskAt(taskId);
  return !!task && allowed(ctx, task);
}

export function taskView(ctx: Context, taskId: string, asOf?: string): Task {
  const current = ctx.revisions.taskAt(taskId);
  if (!current || !allowed(ctx, current)) throw new Error("Task unavailable");
  if (!asOf) return current;
  const past = ctx.revisions.taskAt(taskId, asOf);
  if (!past || !allowed(ctx, past)) throw new Error("Task unavailable");
  return past;
}

export const getTask = taskView;

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function assigned(ctx: Context, requested: string[]): string[] {
  if (!ctx.admin && requested.some(agent => agent !== ctx.agent)) {
    throw new Error("Assigning other agents requires administrator authorization");
  }
  return unique([ctx.agent, ...requested]);
}

function validateCommitMap(refs: Record<string, string>, repositories: string[]): void {
  if (Object.keys(refs).some(repo => !repositories.includes(repo))) {
    throw new Error("Commit reference requires an associated repository");
  }
}

function validateLinks(ctx: Context, taskId: string, relatedTasks: string[]): void {
  for (const linked of relatedTasks) {
    if (linked === taskId || !taskAccess(ctx, linked)) throw new Error("Invalid task relationship");
  }
}

function persist(ctx: Context, task: Task, event: string): Task {
  ctx.revisions.appendTask(task);
  ctx.event(event, task.id, task.revision, task);
  return task;
}

function begin(ctx: Context, input: z.infer<typeof beginInput>): Task {
  if (input.taskId) {
    if (Object.keys(input).length !== 1) throw new Error("Resume accepts only taskId");
    return taskView(ctx, input.taskId);
  }
  if (!input.objective) throw new Error("A new task requires an objective");
  const taskId = randomUUID();
  const repositories = unique(input.repositories ?? []);
  if (!ctx.admin && repositories.some(repo => !ctx.repositories.includes(repo))) {
    throw new Error("Repository outside authorized project scope");
  }
  if (input.parentTask) taskView(ctx, input.parentTask);
  const relatedTasks = unique(input.relatedTasks ?? []);
  validateLinks(ctx, taskId, relatedTasks);
  validateCommitMap(input.startingCommits ?? {}, repositories);
  const now = ctx.now();
  return persist(ctx, {
    schemaVersion: 1, id: taskId, revision: 1, project: ctx.project,
    parentTask: input.parentTask ?? null, relatedTasks, repositories,
    objective: input.objective, acceptanceCriteria: input.acceptanceCriteria ?? [],
    status: "active", assignedAgents: assigned(ctx, input.assignedAgents ?? []), sessions: [ctx.session],
    nodeIds: [], startingCommits: input.startingCommits ?? {}, resultingCommits: {},
    constraints: [], dependencies: [], questions: [], hypotheses: [], checkpoint: null, summary: null,
    createdAt: now, updatedAt: now, completedAt: null,
  }, "task.begin");
}

function nextRevision(ctx: Context, taskId: string, expected: number): Task {
  const task = taskView(ctx, taskId);
  if (task.revision !== expected) throw new Error("Task revision conflict; resume and reconcile");
  if (task.status === "completed") throw new Error("Task already completed");
  return {
    ...task, revision: expected + 1, updatedAt: ctx.now(), sessions: unique([...task.sessions, ctx.session]),
  };
}

function setNodeIds(ctx: Context, task: Task, nodeIds: string[] | undefined): void {
  if (nodeIds === undefined) return;
  const visible = new Set(visibleNodes(ctx, task.id).map(node => node.id));
  if (nodeIds.some(nodeId => !visible.has(nodeId))) throw new Error("Context node unavailable to task");
  task.nodeIds = unique(nodeIds);
}

function checkpoint(ctx: Context, input: z.infer<typeof checkpointInput>): Task {
  const task = nextRevision(ctx, input.taskId, input.expectedRevision);
  if (input.relatedTasks) {
    validateLinks(ctx, task.id, input.relatedTasks);
    task.relatedTasks = unique(input.relatedTasks);
  }
  if (input.assignedAgents) {
    if (!ctx.admin) throw new Error("Assignment changes require administrator authorization");
    task.assignedAgents = assigned(ctx, input.assignedAgents);
  }
  setNodeIds(ctx, task, input.nodeIds);
  task.status = input.status ?? task.status;
  task.constraints = input.constraints ?? task.constraints;
  task.dependencies = input.dependencies ?? task.dependencies;
  task.questions = input.questions ?? task.questions;
  task.hypotheses = input.hypotheses ?? task.hypotheses;
  task.checkpoint = { note: input.note, state: input.state ?? task.checkpoint?.state ?? {} };
  return persist(ctx, task, "task.checkpoint");
}

function complete(ctx: Context, input: z.infer<typeof completeInput>): Task {
  const task = nextRevision(ctx, input.taskId, input.expectedRevision);
  validateCommitMap(input.resultingCommits ?? {}, task.repositories);
  setNodeIds(ctx, task, input.nodeIds);
  task.resultingCommits = input.resultingCommits ?? {};
  task.status = "completed";
  task.completedAt = task.updatedAt;
  task.summary = input.summary;
  return persist(ctx, task, "task.complete");
}

function history(ctx: Context, input: z.infer<typeof historyInput>): { revisions: Task[]; nextBeforeRevision: number | null } {
  taskView(ctx, input.taskId);
  // Filter on historical membership before returning snapshots. Repository membership is immutable.
  const rows = ctx.revisions.taskHistory(input.taskId, input.beforeRevision ?? Number.MAX_SAFE_INTEGER,
    input.limit + 1, ctx.admin ? undefined : ctx.agent);
  const revisions = rows.slice(0, input.limit);
  return { revisions, nextBeforeRevision: rows.length > input.limit ? revisions[revisions.length - 1].revision : null };
}

export const taskTools = {
  context_begin_task: {
    description: "Create a persistent task with an objective, or resume an accessible task using taskId alone.",
    schema: beginInput, run: begin,
  },
  context_checkpoint: {
    description: "Save a checkpoint and optional replacement task fields using the expected revision.",
    schema: checkpointInput, run: checkpoint,
  },
  context_complete_task: {
    description: "Close a task with its outcome. Optional nodeIds replace its evidence references with nodes visible in this task. A lead can resume the assigned child task to read its findings.",
    schema: completeInput, run: complete,
  },
  context_task_history: {
    description: "Read a page of authorized task revisions, newest first. Pass the returned before-revision cursor.",
    schema: historyInput, run: history,
  },
};

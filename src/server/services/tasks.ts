import "server-only";
import { and, asc, count, eq, inArray, isNotNull, isNull, max, ne, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { attachments, comments, projects, subtasks, tasks } from "@/db/schema";
import type { Priority, Status } from "@/lib/constants";
import type { Member, MyTaskItem, TaskDetail, TaskItem } from "@/lib/types";
import type { OrgContext } from "../auth";
import { AppError, NotFoundError } from "../errors";
import { getMembers } from "../members";
import { insertNotifications, type NewNotification, type NotificationRow } from "./notifications";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type TaskRow = typeof tasks.$inferSelect;

export type TaskPatch = Partial<{
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  assigneeId: string | null;
}>;

const POSITION_GAP = 1024;
const MIN_GAP = 1e-6;

const owned = (ctx: OrgContext, taskId: string) =>
  and(eq(tasks.id, taskId), eq(tasks.orgId, ctx.orgId));

const nameOf = (members: Member[], userId: string) =>
  members.find((m) => m.id === userId)?.name ?? "A teammate";

function assertAssignable(members: Member[], assigneeId: string | null | undefined) {
  if (assigneeId && !members.some((m) => m.id === assigneeId)) {
    throw new AppError("That person isn't a member of this team.");
  }
}

/** People following a task, limited to those still in the team. */
function followers(members: Member[], ids: (string | null)[]) {
  return [...new Set(ids)].filter(
    (id): id is string => id !== null && members.some((m) => m.id === id),
  );
}

/** Locks the project so two people can't reorder its board at the same moment. */
async function lockProject(tx: Tx, ctx: OrgContext, projectId: string) {
  const [project] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.orgId, ctx.orgId)))
    .for("update");
  if (!project) throw new NotFoundError("Project not found.");
}

export async function findTask(ctx: OrgContext, taskId: string): Promise<TaskRow> {
  const [task] = await getDb().select().from(tasks).where(owned(ctx, taskId));
  if (!task) throw new NotFoundError("Task not found.");
  return task;
}

async function lockTask(tx: Tx, ctx: OrgContext, taskId: string): Promise<TaskRow> {
  const [task] = await tx.select().from(tasks).where(owned(ctx, taskId)).for("update");
  if (!task) throw new NotFoundError("Task not found.");
  return task;
}

async function endOfColumn(tx: Tx, projectId: string, status: Status) {
  const [row] = await tx
    .select({ value: max(tasks.position) })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.status, status)));
  return (row.value ?? 0) + POSITION_GAP;
}

function statusChange(
  members: Member[],
  ctx: OrgContext,
  before: TaskRow,
  toStatus: Status,
  skip: string | null = null,
): NewNotification[] {
  if (before.status === toStatus) return [];
  return followers(members, [before.assigneeId, before.createdBy])
    .filter((id) => id !== skip)
    .map((recipientId) => ({
      recipientId,
      type: "status_changed" as const,
      taskId: before.id,
      data: { actorName: nameOf(members, ctx.userId), fromStatus: before.status, toStatus },
    }));
}

async function toItems(rows: TaskRow[]): Promise<TaskItem[]> {
  if (!rows.length) return [];
  const db = getDb();
  const ids = rows.map((row) => row.id);
  const [subtaskCounts, commentCounts, attachmentCounts] = await Promise.all([
    db
      .select({
        taskId: subtasks.taskId,
        total: count(),
        done: sql<number>`count(*) filter (where ${subtasks.completed})`.mapWith(Number),
      })
      .from(subtasks)
      .where(inArray(subtasks.taskId, ids))
      .groupBy(subtasks.taskId),
    db
      .select({ taskId: comments.taskId, total: count() })
      .from(comments)
      .where(inArray(comments.taskId, ids))
      .groupBy(comments.taskId),
    db
      .select({ taskId: attachments.taskId, total: count() })
      .from(attachments)
      .where(and(inArray(attachments.taskId, ids), isNotNull(attachments.uploadedAt)))
      .groupBy(attachments.taskId),
  ]);
  const subtasksBy = new Map(subtaskCounts.map((c) => [c.taskId, c]));
  const commentsBy = new Map(commentCounts.map((c) => [c.taskId, c.total]));
  const attachmentsBy = new Map(attachmentCounts.map((c) => [c.taskId, c.total]));
  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueDate: row.dueDate,
    assigneeId: row.assigneeId,
    position: row.position,
    subtaskTotal: subtasksBy.get(row.id)?.total ?? 0,
    subtaskDone: subtasksBy.get(row.id)?.done ?? 0,
    commentCount: commentsBy.get(row.id) ?? 0,
    attachmentCount: attachmentsBy.get(row.id) ?? 0,
  }));
}

export async function listTasks(ctx: OrgContext, projectId: string): Promise<TaskItem[]> {
  const rows = await getDb()
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.orgId, ctx.orgId)))
    .orderBy(asc(tasks.position), asc(tasks.createdAt));
  return toItems(rows);
}

/** The caller's unfinished tasks across every project that isn't archived. */
export async function listMyTasks(ctx: OrgContext): Promise<MyTaskItem[]> {
  const rows = await getDb()
    .select({ task: tasks, projectName: projects.name, projectColor: projects.color })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(tasks.orgId, ctx.orgId),
        eq(tasks.assigneeId, ctx.userId),
        ne(tasks.status, "done"),
        isNull(projects.archivedAt),
      ),
    )
    .orderBy(asc(tasks.createdAt));
  const items = await toItems(rows.map((row) => row.task));
  return items.map((item, i) => ({
    ...item,
    projectName: rows[i].projectName,
    projectColor: rows[i].projectColor,
  }));
}

/** Task counts per project, for the overview page. */
export async function countTasks(ctx: OrgContext) {
  const rows = await getDb()
    .select({
      projectId: tasks.projectId,
      total: count(),
      done: sql<number>`count(*) filter (where ${tasks.status} = 'done')`.mapWith(Number),
    })
    .from(tasks)
    .where(eq(tasks.orgId, ctx.orgId))
    .groupBy(tasks.projectId);
  return new Map(rows.map((row) => [row.projectId, row]));
}

export async function getTaskDetail(ctx: OrgContext, taskId: string): Promise<TaskDetail> {
  const db = getDb();
  const row = await findTask(ctx, taskId);
  const [[task], subtaskRows, commentRows, attachmentRows] = await Promise.all([
    toItems([row]),
    db.select().from(subtasks).where(eq(subtasks.taskId, taskId)).orderBy(asc(subtasks.createdAt)),
    db.select().from(comments).where(eq(comments.taskId, taskId)).orderBy(asc(comments.createdAt)),
    db
      .select()
      .from(attachments)
      .where(and(eq(attachments.taskId, taskId), isNotNull(attachments.uploadedAt)))
      .orderBy(asc(attachments.uploadedAt)),
  ]);
  return {
    task,
    subtasks: subtaskRows.map(({ id, title, completed }) => ({ id, title, completed })),
    comments: commentRows.map(({ id, authorId, body, createdAt }) => ({
      id,
      authorId,
      body,
      createdAt: createdAt.toISOString(),
    })),
    attachments: attachmentRows.map(({ id, name, contentType, size, uploadedBy, uploadedAt }) => ({
      id,
      name,
      contentType,
      size,
      uploadedBy,
      uploadedAt: uploadedAt!.toISOString(),
    })),
  };
}

export async function createTask(
  ctx: OrgContext,
  input: { projectId: string; title: string; status: Status; assigneeId?: string | null },
): Promise<{ taskId: string; notifications: NotificationRow[] }> {
  const members = input.assigneeId ? await getMembers(ctx.orgId) : [];
  assertAssignable(members, input.assigneeId);
  return getDb().transaction(async (tx) => {
    await lockProject(tx, ctx, input.projectId);
    const [task] = await tx
      .insert(tasks)
      .values({
        ...input,
        orgId: ctx.orgId,
        createdBy: ctx.userId,
        position: await endOfColumn(tx, input.projectId, input.status),
      })
      .returning();
    const notifications = await insertNotifications(
      tx,
      ctx,
      task.assigneeId
        ? [
            {
              recipientId: task.assigneeId,
              type: "task_assigned",
              taskId: task.id,
              data: { actorName: nameOf(members, ctx.userId) },
            },
          ]
        : [],
    );
    return { taskId: task.id, notifications };
  });
}

export async function updateTask(
  ctx: OrgContext,
  taskId: string,
  patch: TaskPatch,
): Promise<NotificationRow[]> {
  const { projectId } = await findTask(ctx, taskId);
  const notifies = patch.status !== undefined || patch.assigneeId !== undefined;
  const members = notifies ? await getMembers(ctx.orgId) : [];

  return getDb().transaction(async (tx) => {
    if (patch.status) await lockProject(tx, ctx, projectId);
    const before = await lockTask(tx, ctx, taskId);
    const reassigned = patch.assigneeId !== undefined && patch.assigneeId !== before.assigneeId;
    if (reassigned) assertAssignable(members, patch.assigneeId);

    const movesColumn = patch.status !== undefined && patch.status !== before.status;
    await tx
      .update(tasks)
      .set({
        ...patch,
        ...(movesColumn && { position: await endOfColumn(tx, projectId, patch.status!) }),
      })
      .where(owned(ctx, taskId));

    const items: NewNotification[] = [];
    const newAssignee = reassigned ? (patch.assigneeId ?? null) : null;
    if (newAssignee) {
      items.push({
        recipientId: newAssignee,
        type: "task_assigned",
        taskId,
        data: { actorName: nameOf(members, ctx.userId) },
      });
    }
    if (patch.status) items.push(...statusChange(members, ctx, before, patch.status, newAssignee));
    return insertNotifications(tx, ctx, items);
  });
}

/** Moves a card to `status`, directly below `afterTaskId` (or to the top when null). */
export async function moveTask(
  ctx: OrgContext,
  taskId: string,
  status: Status,
  afterTaskId: string | null,
): Promise<NotificationRow[]> {
  const { projectId } = await findTask(ctx, taskId);
  const members = await getMembers(ctx.orgId);

  return getDb().transaction(async (tx) => {
    await lockProject(tx, ctx, projectId);
    const before = await lockTask(tx, ctx, taskId);
    const column = (
      await tx
        .select({ id: tasks.id, position: tasks.position })
        .from(tasks)
        .where(and(eq(tasks.projectId, projectId), eq(tasks.status, status)))
        .orderBy(asc(tasks.position), asc(tasks.createdAt))
    ).filter((t) => t.id !== taskId);

    // The card above may have been moved by someone else; then go to the end.
    const found = column.findIndex((t) => t.id === afterTaskId);
    const index = afterTaskId === null ? 0 : found === -1 ? column.length : found + 1;
    const above = column[index - 1]?.position;
    const below = column[index]?.position;

    let position: number;
    if (above === undefined && below === undefined) position = POSITION_GAP;
    else if (above === undefined) position = below! - POSITION_GAP;
    else if (below === undefined) position = above + POSITION_GAP;
    else position = (above + below) / 2;

    if (above !== undefined && below !== undefined && below - above < MIN_GAP) {
      // No room left between the neighbours, so renumber the column.
      const order = column.map((t) => t.id);
      order.splice(index, 0, taskId);
      for (const [i, id] of order.entries()) {
        await tx.update(tasks).set({ position: (i + 1) * POSITION_GAP }).where(owned(ctx, id));
      }
      position = (index + 1) * POSITION_GAP;
    }

    await tx.update(tasks).set({ status, position }).where(owned(ctx, taskId));
    return insertNotifications(tx, ctx, statusChange(members, ctx, before, status));
  });
}

export async function deleteTask(ctx: OrgContext, taskId: string) {
  const rows = await getDb().delete(tasks).where(owned(ctx, taskId)).returning();
  if (!rows.length) throw new NotFoundError("Task not found.");
}

export async function addSubtask(ctx: OrgContext, taskId: string, title: string) {
  await findTask(ctx, taskId);
  await getDb().insert(subtasks).values({ orgId: ctx.orgId, taskId, title });
}

export async function updateSubtask(
  ctx: OrgContext,
  subtaskId: string,
  patch: Partial<{ title: string; completed: boolean }>,
): Promise<string> {
  const [row] = await getDb()
    .update(subtasks)
    .set(patch)
    .where(and(eq(subtasks.id, subtaskId), eq(subtasks.orgId, ctx.orgId)))
    .returning();
  if (!row) throw new NotFoundError("Subtask not found.");
  return row.taskId;
}

export async function deleteSubtask(ctx: OrgContext, subtaskId: string): Promise<string> {
  const [row] = await getDb()
    .delete(subtasks)
    .where(and(eq(subtasks.id, subtaskId), eq(subtasks.orgId, ctx.orgId)))
    .returning();
  if (!row) throw new NotFoundError("Subtask not found.");
  return row.taskId;
}

export async function addComment(
  ctx: OrgContext,
  taskId: string,
  body: string,
): Promise<NotificationRow[]> {
  const task = await findTask(ctx, taskId);
  const members = await getMembers(ctx.orgId);
  return getDb().transaction(async (tx) => {
    const earlier = await tx
      .selectDistinct({ authorId: comments.authorId })
      .from(comments)
      .where(eq(comments.taskId, taskId));
    await tx.insert(comments).values({ orgId: ctx.orgId, taskId, authorId: ctx.userId, body });
    const excerpt = body.length > 200 ? `${body.slice(0, 199)}…` : body;
    return insertNotifications(
      tx,
      ctx,
      followers(members, [task.assigneeId, task.createdBy, ...earlier.map((c) => c.authorId)]).map(
        (recipientId) => ({
          recipientId,
          type: "comment_added",
          taskId,
          data: { actorName: nameOf(members, ctx.userId), excerpt },
        }),
      ),
    );
  });
}

import "server-only";
import { and, asc, count, eq, ilike, inArray, isNotNull, isNull, lt, max, ne, or, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { attachments, comments, notifications, projects, subtasks, taskAssignees, tasks } from "@/db/schema";
import type { Priority, Status } from "@/lib/constants";
import type { Member, MyTaskItem, TaskDetail, TaskItem } from "@/lib/types";
import { isOrgAdmin, type OrgContext } from "../auth";
import { AppError, NotFoundError } from "../errors";
import { getMembers } from "../members";
import { insertNotifications, type NotificationRow } from "./notifications";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type TaskRow = typeof tasks.$inferSelect;

export type TaskPatch = Partial<{
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  dueDate: string | null;
}>;

const POSITION_GAP = 1024;
const MIN_GAP = 1e-6;

const owned = (ctx: OrgContext, taskId: string) =>
  and(eq(tasks.id, taskId), eq(tasks.orgId, ctx.orgId));

const nameOf = (members: Member[], userId: string) =>
  members.find((m) => m.id === userId)?.name ?? "A teammate";

function assertAssignable(members: Member[], userIds: string[]) {
  if (!userIds.every((id) => members.some((m) => m.id === id))) {
    throw new AppError("That person isn't a member of this team.");
  }
}

/** People following a task, limited to those still in the team. */
function followers(members: Member[], ids: string[]) {
  return [...new Set(ids)].filter((id) => members.some((m) => m.id === id));
}

async function assigneesOf(tx: Tx, taskId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: taskAssignees.userId })
    .from(taskAssignees)
    .where(eq(taskAssignees.taskId, taskId));
  return rows.map((row) => row.userId);
}

/** Adds people to a task and tells the ones who weren't on it yet. */
async function assign(
  tx: Tx,
  ctx: OrgContext,
  members: Member[],
  taskId: string,
  userIds: string[],
): Promise<NotificationRow[]> {
  if (!userIds.length) return [];
  const added = await tx
    .insert(taskAssignees)
    .values(userIds.map((userId) => ({ orgId: ctx.orgId, taskId, userId })))
    .onConflictDoNothing()
    .returning();
  return insertNotifications(
    tx,
    ctx,
    added.map(({ userId }) => ({
      recipientId: userId,
      type: "task_assigned",
      taskId,
      data: { actorName: nameOf(members, ctx.userId) },
    })),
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

async function notifyStatusChange(
  tx: Tx,
  ctx: OrgContext,
  members: Member[],
  before: TaskRow,
  toStatus: Status,
): Promise<NotificationRow[]> {
  if (before.status === toStatus) return [];
  const recipients = followers(members, [...(await assigneesOf(tx, before.id)), before.createdBy]);
  return insertNotifications(
    tx,
    ctx,
    recipients.map((recipientId) => ({
      recipientId,
      type: "status_changed",
      taskId: before.id,
      data: { actorName: nameOf(members, ctx.userId), fromStatus: before.status, toStatus },
    })),
  );
}

async function toItems(rows: TaskRow[]): Promise<TaskItem[]> {
  if (!rows.length) return [];
  const db = getDb();
  const ids = rows.map((row) => row.id);
  const [assignees, subtaskCounts, commentCounts, attachmentCounts] = await Promise.all([
    db
      .select({ taskId: taskAssignees.taskId, userId: taskAssignees.userId })
      .from(taskAssignees)
      .where(inArray(taskAssignees.taskId, ids))
      .orderBy(asc(taskAssignees.createdAt), asc(taskAssignees.userId)),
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
  const assigneesBy = Map.groupBy(assignees, (a) => a.taskId);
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
    assigneeIds: assigneesBy.get(row.id)?.map((a) => a.userId) ?? [],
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
    .innerJoin(
      taskAssignees,
      and(eq(taskAssignees.taskId, tasks.id), eq(taskAssignees.userId, ctx.userId)),
    )
    .where(
      and(
        eq(tasks.orgId, ctx.orgId),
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

export type TaskFilters = {
  text?: string;
  projectId?: string;
  /** Tasks that all of these people are assigned to. */
  assigneeIds?: string[];
  status?: Status[];
  dueBefore?: string;
  limit: number;
};

/**
 * Tasks across the team's projects, soonest due first. Leaves out finished tasks
 * unless a status is given, and archived projects unless one is picked.
 */
export async function findTasks(
  ctx: OrgContext,
  { text, projectId, assigneeIds = [], status, dueBefore, limit }: TaskFilters,
): Promise<MyTaskItem[]> {
  const db = getDb();
  const words = text?.split(/\s+/).map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`) ?? [];
  const rows = await db
    .select({ task: tasks, projectName: projects.name, projectColor: projects.color })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(tasks.orgId, ctx.orgId),
        projectId ? eq(tasks.projectId, projectId) : isNull(projects.archivedAt),
        status ? inArray(tasks.status, status) : ne(tasks.status, "done"),
        dueBefore ? lt(tasks.dueDate, dueBefore) : undefined,
        ...assigneeIds.map((userId) =>
          inArray(
            tasks.id,
            db
              .select({ id: taskAssignees.taskId })
              .from(taskAssignees)
              .where(eq(taskAssignees.userId, userId)),
          ),
        ),
        ...words.map((word) =>
          or(ilike(tasks.title, word), ilike(tasks.description, word), ilike(projects.name, word)),
        ),
      ),
    )
    // Postgres puts tasks without a due date last.
    .orderBy(asc(tasks.dueDate), asc(tasks.createdAt))
    .limit(limit);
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
  const [[task], subtaskRows, commentRows, attachmentRows, admin] = await Promise.all([
    toItems([row]),
    db.select().from(subtasks).where(eq(subtasks.taskId, taskId)).orderBy(asc(subtasks.createdAt)),
    db.select().from(comments).where(eq(comments.taskId, taskId)).orderBy(asc(comments.createdAt)),
    db
      .select()
      .from(attachments)
      .where(and(eq(attachments.taskId, taskId), isNotNull(attachments.uploadedAt)))
      .orderBy(asc(attachments.uploadedAt)),
    isOrgAdmin(),
  ]);
  return {
    task,
    subtasks: subtaskRows.map(({ id, title, completed }) => ({ id, title, completed })),
    comments: commentRows.map(({ id, authorId, body, createdAt }) => ({
      id,
      authorId,
      body,
      createdAt: createdAt.toISOString(),
      canDelete: admin || authorId === ctx.userId,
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
  { assigneeIds = [], ...input }: {
    projectId: string;
    title: string;
    status: Status;
    description?: string;
    priority?: Priority;
    dueDate?: string;
    assigneeIds?: string[];
  },
): Promise<{ taskId: string; notifications: NotificationRow[] }> {
  const members = assigneeIds.length ? await getMembers(ctx.orgId) : [];
  assertAssignable(members, assigneeIds);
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
    return { taskId: task.id, notifications: await assign(tx, ctx, members, task.id, assigneeIds) };
  });
}

export async function updateTask(
  ctx: OrgContext,
  taskId: string,
  patch: TaskPatch,
  assignees: { add: string[]; remove: string[] } = { add: [], remove: [] },
): Promise<NotificationRow[]> {
  const { projectId } = await findTask(ctx, taskId);
  const members = patch.status || assignees.add.length ? await getMembers(ctx.orgId) : [];
  assertAssignable(members, assignees.add);
  const changesFields = Object.values(patch).some((value) => value !== undefined);

  return getDb().transaction(async (tx) => {
    if (patch.status) await lockProject(tx, ctx, projectId);
    const before = await lockTask(tx, ctx, taskId);
    const movesColumn = patch.status !== undefined && patch.status !== before.status;
    if (changesFields) {
      await tx
        .update(tasks)
        .set({
          ...patch,
          ...(movesColumn && { position: await endOfColumn(tx, projectId, patch.status!) }),
        })
        .where(owned(ctx, taskId));
    }
    if (assignees.remove.length) {
      await tx
        .delete(taskAssignees)
        .where(and(eq(taskAssignees.taskId, taskId), inArray(taskAssignees.userId, assignees.remove)));
    }
    return [
      ...(patch.status ? await notifyStatusChange(tx, ctx, members, before, patch.status) : []),
      ...(await assign(tx, ctx, members, taskId, assignees.add)),
    ];
  });
}

/**
 * Adds or removes one person. It never replaces the whole list, so two people
 * changing it at the same moment can't undo each other.
 */
export async function setAssigned(
  ctx: OrgContext,
  taskId: string,
  userId: string,
  assigned: boolean,
): Promise<NotificationRow[]> {
  await findTask(ctx, taskId);
  if (!assigned) {
    await getDb()
      .delete(taskAssignees)
      .where(and(eq(taskAssignees.taskId, taskId), eq(taskAssignees.userId, userId)));
    return [];
  }
  const members = await getMembers(ctx.orgId);
  assertAssignable(members, [userId]);
  return getDb().transaction((tx) => assign(tx, ctx, members, taskId, [userId]));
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
    return notifyStatusChange(tx, ctx, members, before, status);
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
    const assigneeIds = await assigneesOf(tx, taskId);
    const excerpt = body.length > 200 ? `${body.slice(0, 199)}…` : body;
    return insertNotifications(
      tx,
      ctx,
      followers(members, [...assigneeIds, task.createdBy, ...earlier.map((c) => c.authorId)]).map(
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

/** For the comment's author and team admins. Tells nobody. */
export async function deleteComment(ctx: OrgContext, commentId: string): Promise<string> {
  const admin = await isOrgAdmin();
  return getDb().transaction(async (tx) => {
    const target = and(eq(comments.id, commentId), eq(comments.orgId, ctx.orgId));
    const [comment] = await tx.select().from(comments).where(target).for("update");
    if (!comment) throw new NotFoundError("Comment not found.");
    if (!admin && comment.authorId !== ctx.userId) {
      throw new AppError("Only the person who wrote a comment or a team admin can delete it.");
    }
    // The alerts quote the comment, so they go too. They were saved in the same
    // transaction as the comment, which gives them exactly the same time.
    await tx.delete(notifications).where(
      and(
        eq(notifications.taskId, comment.taskId),
        eq(notifications.type, "comment_added"),
        eq(notifications.actorId, comment.authorId),
        eq(
          notifications.createdAt,
          tx.select({ createdAt: comments.createdAt }).from(comments).where(target),
        ),
      ),
    );
    await tx.delete(comments).where(target);
    return comment.taskId;
  });
}

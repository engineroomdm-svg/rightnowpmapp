import "server-only";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { notifications, projects, tasks, userSettings } from "@/db/schema";
import type { NotificationType } from "@/lib/constants";
import type { NotificationData, NotificationFeed } from "@/lib/types";
import type { OrgContext } from "../auth";

export type NewNotification = {
  recipientId: string;
  type: NotificationType;
  taskId: string;
  data: NotificationData;
};

export type NotificationRow = typeof notifications.$inferSelect;

const FEED_SIZE = 30;

/**
 * Saves notifications inside the caller's transaction and returns the rows to email.
 * This is the one place that guarantees nobody is notified about their own action.
 */
export async function insertNotifications(
  tx: Pick<Db, "insert">,
  ctx: OrgContext,
  items: NewNotification[],
): Promise<NotificationRow[]> {
  const values = items
    .filter((item) => item.recipientId !== ctx.userId)
    .map((item) => ({ ...item, orgId: ctx.orgId, actorId: ctx.userId }));
  return values.length ? tx.insert(notifications).values(values).returning() : [];
}

const mine = (ctx: OrgContext) =>
  and(eq(notifications.recipientId, ctx.userId), eq(notifications.orgId, ctx.orgId));

export async function getNotificationFeed(ctx: OrgContext): Promise<NotificationFeed> {
  const db = getDb();
  const [rows, [unread]] = await Promise.all([
    db
      .select({
        id: notifications.id,
        type: notifications.type,
        data: notifications.data,
        taskId: notifications.taskId,
        taskTitle: tasks.title,
        projectId: tasks.projectId,
        projectName: projects.name,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .innerJoin(tasks, eq(tasks.id, notifications.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(mine(ctx))
      .orderBy(desc(notifications.createdAt))
      .limit(FEED_SIZE),
    db
      .select({ value: count() })
      .from(notifications)
      .where(and(mine(ctx), isNull(notifications.readAt))),
  ]);
  return {
    items: rows.map((row) => ({
      ...row,
      readAt: row.readAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
    unreadCount: unread.value,
  };
}

/** Marks one notification read, or all of them when no id is given. */
export async function markNotificationsRead(ctx: OrgContext, notificationId?: string) {
  await getDb()
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        mine(ctx),
        isNull(notifications.readAt),
        notificationId ? eq(notifications.id, notificationId) : undefined,
      ),
    );
}

export async function getEmailAlerts(userId: string): Promise<boolean> {
  const [row] = await getDb().select().from(userSettings).where(eq(userSettings.userId, userId));
  return row?.emailAlerts ?? true;
}

export async function setEmailAlerts(userId: string, emailAlerts: boolean) {
  await getDb()
    .insert(userSettings)
    .values({ userId, emailAlerts })
    .onConflictDoUpdate({ target: userSettings.userId, set: { emailAlerts, updatedAt: new Date() } });
}

/** Of the given users, the ones who have turned email alerts off. */
export async function getEmailOptOuts(userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await getDb()
    .select({ userId: userSettings.userId })
    .from(userSettings)
    .where(and(inArray(userSettings.userId, userIds), eq(userSettings.emailAlerts, false)));
  return new Set(rows.map((row) => row.userId));
}

import {
  boolean,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { NOTIFICATION_TYPES, PRIORITIES, STATUSES, type ProjectColor } from "../lib/constants";
import type { NotificationData } from "../lib/types";

// Users and organizations live in Clerk. `orgId`, `userId`, `authorId` and
// similar columns hold Clerk ids. Child tables carry `orgId` too, and their
// foreign keys include it, so a row can never point at another team's data.

export const taskStatus = pgEnum("task_status", STATUSES);
export const taskPriority = pgEnum("task_priority", PRIORITIES);
export const notificationType = pgEnum("notification_type", NOTIFICATION_TYPES);

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true })
  .notNull()
  .defaultNow()
  .$onUpdate(() => new Date());

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    color: text("color").$type<ProjectColor>().notNull().default("teal"),
    createdBy: text("created_by").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("projects_id_org_unique").on(t.id, t.orgId),
    index("projects_org_idx").on(t.orgId, t.createdAt),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    projectId: uuid("project_id").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: taskStatus("status").notNull().default("todo"),
    priority: taskPriority("priority").notNull().default("medium"),
    dueDate: date("due_date", { mode: "string" }),
    /**
     * No longer used: see `taskAssignees`. Kept so that the version that was live
     * before it keeps working during a deploy, or after a rollback.
     */
    legacyAssigneeId: text("assignee_id"),
    createdBy: text("created_by").notNull(),
    /** Order inside a board column. New cards land between their neighbours. */
    position: doublePrecision("position").notNull(),
    createdAt,
    updatedAt,
  },
  (t) => [
    unique("tasks_id_org_unique").on(t.id, t.orgId),
    foreignKey({
      name: "tasks_project_fk",
      columns: [t.projectId, t.orgId],
      foreignColumns: [projects.id, projects.orgId],
    }).onDelete("cascade"),
    index("tasks_board_idx").on(t.projectId, t.status, t.position),
  ],
);

/** The people a task is assigned to. All of them are equal. */
export const taskAssignees = pgTable(
  "task_assignees",
  {
    orgId: text("org_id").notNull(),
    taskId: uuid("task_id").notNull(),
    userId: text("user_id").notNull(),
    createdAt,
  },
  (t) => [
    primaryKey({ name: "task_assignees_pk", columns: [t.taskId, t.userId] }),
    foreignKey({
      name: "task_assignees_task_fk",
      columns: [t.taskId, t.orgId],
      foreignColumns: [tasks.id, tasks.orgId],
    }).onDelete("cascade"),
    index("task_assignees_user_idx").on(t.userId, t.orgId),
  ],
);

export const subtasks = pgTable(
  "subtasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    taskId: uuid("task_id").notNull(),
    title: text("title").notNull(),
    completed: boolean("completed").notNull().default(false),
    createdAt,
  },
  (t) => [
    foreignKey({
      name: "subtasks_task_fk",
      columns: [t.taskId, t.orgId],
      foreignColumns: [tasks.id, tasks.orgId],
    }).onDelete("cascade"),
    index("subtasks_task_idx").on(t.taskId, t.createdAt),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    taskId: uuid("task_id").notNull(),
    authorId: text("author_id").notNull(),
    body: text("body").notNull(),
    createdAt,
  },
  (t) => [
    foreignKey({
      name: "comments_task_fk",
      columns: [t.taskId, t.orgId],
      foreignColumns: [tasks.id, tasks.orgId],
    }).onDelete("cascade"),
    index("comments_task_idx").on(t.taskId, t.createdAt),
  ],
);

/** The files themselves are in Vercel Blob, at the path from `blobPath`. */
export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    taskId: uuid("task_id").notNull(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    uploadedBy: text("uploaded_by").notNull(),
    /** Null until the browser has finished sending the file. */
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    foreignKey({
      name: "attachments_task_fk",
      columns: [t.taskId, t.orgId],
      foreignColumns: [tasks.id, tasks.orgId],
    }).onDelete("cascade"),
    index("attachments_task_idx").on(t.taskId, t.uploadedAt),
    index("attachments_org_idx").on(t.orgId, t.createdAt),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    recipientId: text("recipient_id").notNull(),
    actorId: text("actor_id").notNull(),
    type: notificationType("type").notNull(),
    taskId: uuid("task_id").notNull(),
    data: jsonb("data").$type<NotificationData>().notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt,
  },
  (t) => [
    foreignKey({
      name: "notifications_task_fk",
      columns: [t.taskId, t.orgId],
      foreignColumns: [tasks.id, tasks.orgId],
    }).onDelete("cascade"),
    index("notifications_recipient_idx").on(t.recipientId, t.orgId, t.createdAt),
    index("notifications_task_idx").on(t.taskId),
  ],
);

/** One row per user, shared by all their teams. No row means the defaults. */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id").primaryKey(),
  emailAlerts: boolean("email_alerts").notNull().default(true),
  updatedAt,
});

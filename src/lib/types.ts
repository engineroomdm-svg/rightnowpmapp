import type { NotificationType, Priority, ProjectColor, Status } from "./constants";

export type Member = { id: string; name: string; imageUrl: string | null };
/** A row on the Team page. */
export type TeamMember = Member & { email: string; isAdmin: boolean };
/** An invite nobody has accepted. Its link works until it expires. */
export type UnansweredInvite = {
  id: string;
  email: string;
  isAdmin: boolean;
  sentAt: string;
  expired: boolean;
};

export type ProjectItem = {
  id: string;
  name: string;
  description: string;
  color: ProjectColor;
  archivedAt: string | null;
};

export type TaskItem = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  /** Calendar date, YYYY-MM-DD, with no time zone. */
  dueDate: string | null;
  /** In the order they were added. */
  assigneeIds: string[];
  position: number;
  subtaskTotal: number;
  subtaskDone: number;
  commentCount: number;
  attachmentCount: number;
};

/** A task on the My Tasks page, which mixes projects. */
export type MyTaskItem = TaskItem & { projectName: string; projectColor: ProjectColor };

export type SubtaskItem = { id: string; title: string; completed: boolean };
export type CommentItem = {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  /** Whether the person looking at it may delete it. */
  canDelete: boolean;
};
export type AttachmentItem = {
  id: string;
  name: string;
  contentType: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
};

export type TaskDetail = {
  task: TaskItem;
  subtasks: SubtaskItem[];
  comments: CommentItem[];
  attachments: AttachmentItem[];
};

export type NotificationData = {
  actorName: string;
  fromStatus?: Status;
  toStatus?: Status;
  excerpt?: string;
};

export type NotificationItem = {
  id: string;
  type: NotificationType;
  data: NotificationData;
  taskId: string;
  taskTitle: string;
  projectId: string;
  projectName: string;
  readAt: string | null;
  createdAt: string;
};

export type NotificationFeed = { items: NotificationItem[]; unreadCount: number };

export type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: string };

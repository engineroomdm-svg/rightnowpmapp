export const STATUSES = ["todo", "in_progress", "review", "done"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  review: "Review",
  done: "Done",
};

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

export const PROJECT_COLORS = ["teal", "blue", "violet", "rose", "amber", "green"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

export const PROJECT_COLOR_CLASSES: Record<ProjectColor, string> = {
  teal: "bg-teal-600",
  blue: "bg-blue-600",
  violet: "bg-violet-600",
  rose: "bg-rose-600",
  amber: "bg-amber-500",
  green: "bg-green-600",
};

export const NOTIFICATION_TYPES = ["task_assigned", "status_changed", "comment_added"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Every download passes through the app, so very large files don't fit. */
export const MAX_FILE_SIZE = 100 * 1024 * 1024;

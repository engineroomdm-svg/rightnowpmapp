import { STATUS_LABELS, type NotificationType } from "./constants";
import type { NotificationData } from "./types";

/** The part of the sentence after the person's name. */
export function describeNotification(type: NotificationType, data: NotificationData): string {
  switch (type) {
    case "task_assigned":
      return "assigned you a task";
    case "status_changed":
      return data.toStatus ? `moved a task to ${STATUS_LABELS[data.toStatus]}` : "moved a task";
    case "comment_added":
      return "commented on a task";
  }
}

import { PRIORITIES } from "./constants";
import type { TaskItem } from "./types";

export const DUE_GROUPS = ["Overdue", "Today", "Next 7 days", "Later", "No due date"] as const;
export type DueGroup = (typeof DUE_GROUPS)[number];

function addDays(date: string, days: number) {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function dueGroup(dueDate: string | null, today: string): DueGroup {
  if (!dueDate) return "No due date";
  if (dueDate < today) return "Overdue";
  if (dueDate === today) return "Today";
  return dueDate <= addDays(today, 7) ? "Next 7 days" : "Later";
}

/** Splits tasks by when they are due, earliest first and then most urgent. Skips empty groups. */
export function groupByDue<T extends Pick<TaskItem, "dueDate" | "priority">>(tasks: T[], today: string) {
  const sorted = tasks.toSorted(
    (a, b) =>
      (a.dueDate ?? "").localeCompare(b.dueDate ?? "") ||
      PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority),
  );
  return DUE_GROUPS.map((label) => ({
    label,
    tasks: sorted.filter((task) => dueGroup(task.dueDate, today) === label),
  })).filter((group) => group.tasks.length > 0);
}

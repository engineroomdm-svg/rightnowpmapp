"use client";

import {
  ChevronDownIcon,
  ChevronsUpIcon,
  ChevronUpIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleEllipsisIcon,
  EqualIcon,
} from "lucide-react";
import { PRIORITY_LABELS, STATUS_LABELS, type Priority, type Status } from "@/lib/constants";
import { formatDueDate, useToday } from "@/lib/dates";
import { cn } from "@/lib/utils";

const statusIcons = {
  todo: { Icon: CircleDashedIcon, className: "text-slate-500" },
  in_progress: { Icon: CircleDotIcon, className: "text-blue-600" },
  review: { Icon: CircleEllipsisIcon, className: "text-violet-600" },
  done: { Icon: CircleCheckIcon, className: "text-green-600" },
} satisfies Record<Status, unknown>;

const priorityIcons = {
  low: { Icon: ChevronDownIcon, className: "text-slate-500" },
  medium: { Icon: EqualIcon, className: "text-slate-600" },
  high: { Icon: ChevronUpIcon, className: "text-amber-600" },
  urgent: { Icon: ChevronsUpIcon, className: "text-red-600" },
} satisfies Record<Priority, unknown>;

export function StatusLabel({ status }: { status: Status }) {
  const { Icon, className } = statusIcons[status];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon className={cn("size-4", className)} aria-hidden /> {STATUS_LABELS[status]}
    </span>
  );
}

export function PriorityLabel({ priority }: { priority: Priority }) {
  const { Icon, className } = priorityIcons[priority];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <Icon className={cn("size-4", className)} aria-hidden /> {PRIORITY_LABELS[priority]}
    </span>
  );
}

export function DueDate({ date, status }: { date: string; status: Status }) {
  const today = useToday();
  const overdue = today !== null && status !== "done" && date < today;
  return (
    <span className={cn("whitespace-nowrap tabular-nums", overdue && "font-medium text-destructive")}>
      {date === today ? "Today" : formatDueDate(date, today)}
      {overdue && <span className="sr-only"> (overdue)</span>}
    </span>
  );
}

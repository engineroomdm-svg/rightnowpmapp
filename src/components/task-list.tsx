"use client";

import { ArrowDownIcon, ArrowUpIcon, MessageSquareIcon, PaperclipIcon, SquareCheckIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { PRIORITIES, STATUSES } from "@/lib/constants";
import type { Member, TaskItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MemberAvatar } from "./member-avatar";
import { DueDate, PriorityLabel, StatusLabel } from "./task-fields";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

type SortKey = "title" | "status" | "priority" | "dueDate" | "assignee";
type Sort = { key: SortKey; descending: boolean } | null;

const COLUMNS: { key: SortKey; label: string; className?: string }[] = [
  { key: "title", label: "Task" },
  { key: "status", label: "Status", className: "w-36" },
  { key: "priority", label: "Priority", className: "hidden w-28 sm:table-cell" },
  { key: "dueDate", label: "Due", className: "hidden w-28 sm:table-cell" },
  { key: "assignee", label: "Assignee", className: "hidden w-44 lg:table-cell" },
];

/** Null sorts last in both directions. */
function sortValue(task: TaskItem, key: SortKey, names: Map<string, string>) {
  switch (key) {
    case "title":
      return task.title.toLowerCase();
    case "status":
      return STATUSES.indexOf(task.status);
    case "priority":
      return PRIORITIES.indexOf(task.priority);
    case "dueDate":
      return task.dueDate;
    case "assignee":
      return task.assigneeId ? (names.get(task.assigneeId) ?? "").toLowerCase() : null;
  }
}

function sortTasks(tasks: TaskItem[], sort: Sort, members: Member[]) {
  const names = new Map(members.map((m) => [m.id, m.name]));
  const boardOrder = (a: TaskItem, b: TaskItem) =>
    STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || a.position - b.position;
  return tasks.toSorted((a, b) => {
    if (!sort) return boardOrder(a, b);
    const x = sortValue(a, sort.key, names);
    const y = sortValue(b, sort.key, names);
    if (x === y) return boardOrder(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    const order =
      typeof x === "string" && typeof y === "string" ? x.localeCompare(y) : x < y ? -1 : 1;
    return sort.descending ? -order : order;
  });
}

export function TaskList({
  tasks,
  members,
  onOpen,
}: {
  tasks: TaskItem[];
  members: Member[];
  onOpen: (taskId: string) => void;
}) {
  const [sort, setSort] = useState<Sort>(null);
  const sorted = useMemo(() => sortTasks(tasks, sort, members), [tasks, sort, members]);
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // Ascending, then descending, then back to board order.
  const toggle = (key: SortKey) =>
    setSort((current) => {
      if (current?.key !== key) return { key, descending: false };
      return current.descending ? null : { key, descending: true };
    });

  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {COLUMNS.map(({ key, label, className }) => {
            const active = sort?.key === key;
            const Arrow = active && sort.descending ? ArrowDownIcon : ArrowUpIcon;
            return (
              <TableHead
                key={key}
                className={cn("px-0", className)}
                aria-sort={!active ? "none" : sort.descending ? "descending" : "ascending"}
              >
                <button
                  type="button"
                  onClick={() => toggle(key)}
                  className="group flex h-9 w-full items-center gap-1 rounded-md px-2 text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {label}
                  <Arrow
                    aria-hidden
                    className={cn("size-3.5", !active && "opacity-0 group-hover:opacity-50")}
                  />
                </button>
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((task) => {
          const assignee = task.assigneeId ? byId.get(task.assigneeId) : undefined;
          return (
            <TableRow key={task.id} className="cursor-pointer" onClick={() => onOpen(task.id)}>
              <TableCell className="h-11">
                <span className="flex items-center gap-3">
                  <button
                    type="button"
                    className={cn(
                      "min-w-0 truncate rounded-sm text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      task.status === "done" && "font-normal text-muted-foreground",
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(task.id);
                    }}
                  >
                    {task.title}
                  </button>
                  <TaskCounts task={task} />
                </span>
              </TableCell>
              <TableCell>
                <StatusLabel status={task.status} />
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <PriorityLabel priority={task.priority} />
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                {task.dueDate && <DueDate date={task.dueDate} status={task.status} />}
              </TableCell>
              <TableCell className="hidden lg:table-cell">
                {task.assigneeId && (
                  <span className="flex items-center gap-2">
                    <MemberAvatar member={assignee} />
                    <span className="truncate">{assignee?.name ?? "Former member"}</span>
                  </span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function TaskCounts({ task }: { task: TaskItem }) {
  if (!task.subtaskTotal && !task.attachmentCount && !task.commentCount) return null;
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-xs text-muted-foreground tabular-nums">
      {task.subtaskTotal > 0 && (
        <span className="flex items-center gap-1">
          <SquareCheckIcon className="size-3.5" aria-hidden />
          <span className="sr-only">Subtasks done: </span>
          {task.subtaskDone}/{task.subtaskTotal}
        </span>
      )}
      {task.attachmentCount > 0 && (
        <span className="flex items-center gap-1">
          <PaperclipIcon className="size-3.5" aria-hidden />
          <span className="sr-only">Files: </span>
          {task.attachmentCount}
        </span>
      )}
      {task.commentCount > 0 && (
        <span className="flex items-center gap-1">
          <MessageSquareIcon className="size-3.5" aria-hidden />
          <span className="sr-only">Comments: </span>
          {task.commentCount}
        </span>
      )}
    </span>
  );
}

"use client";

import Link from "next/link";
import { toast } from "sonner";
import { PROJECT_COLOR_CLASSES } from "@/lib/constants";
import { useToday } from "@/lib/dates";
import { groupByDue } from "@/lib/my-tasks";
import type { Member, MyTaskItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { TaskDrawer } from "./task-drawer";
import { DueDate, PriorityLabel, StatusLabel } from "./task-fields";
import { TaskCounts } from "./task-list";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { useTaskChanges } from "./use-task-changes";

export function MyTasks({
  userId,
  tasks: savedTasks,
  members,
  serverDate,
}: {
  userId: string;
  tasks: MyTaskItem[];
  members: Member[];
  /** Stands in for today until the browser, which knows the time zone, takes over. */
  serverDate: string;
}) {
  const { tasks, openTaskId, open, close, update, assign, remove } = useTaskChanges(savedTasks);
  const today = useToday() ?? serverDate;
  // Finishing a task or taking yourself off it takes it off the list before the save completes.
  const mine = tasks.filter((task) => task.status !== "done" && task.assigneeIds.includes(userId));

  const complete = (task: MyTaskItem) =>
    update(task.id, { status: "done" }, () =>
      toast.success("Task done", {
        description: task.title,
        action: { label: "Undo", onClick: () => update(task.id, { status: task.status }) },
      }),
    );

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8">
      <h1 className="text-2xl font-semibold tracking-tight">My Tasks</h1>

      {mine.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed px-6 py-16 text-center">
          <h2 className="font-medium">Nothing on your list</h2>
          <p className="mx-auto mt-1 mb-5 max-w-sm text-sm text-muted-foreground">
            Open tasks assigned to you, from every project, show up here. To add one, open a task in
            a project and add yourself as an assignee.
          </p>
          <Button asChild variant="outline">
            <Link href="/projects">See all projects</Link>
          </Button>
        </div>
      ) : (
        groupByDue(mine, today).map((group) => (
          <section key={group.label} className="mt-6">
            <h2
              className={cn(
                "mb-2 text-sm font-medium",
                group.label === "Overdue" && "text-destructive",
              )}
            >
              {group.label}
              <span className="ml-2 font-normal text-muted-foreground tabular-nums">
                {group.tasks.length}
              </span>
            </h2>
            <ul className="divide-y rounded-lg border">
              {group.tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  onOpen={() => open(task.id)}
                  onComplete={() => complete(task)}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      <TaskDrawer
        taskId={openTaskId}
        listTask={tasks.find((task) => task.id === openTaskId)}
        members={members}
        onClose={close}
        onUpdate={update}
        onAssign={assign}
        onDelete={remove}
      />
    </div>
  );
}

function TaskRow({
  task,
  onOpen,
  onComplete,
}: {
  task: MyTaskItem;
  onOpen: () => void;
  onComplete: () => void;
}) {
  return (
    <li className="relative flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent/60">
      <Checkbox
        className="relative z-10"
        checked={false}
        onCheckedChange={onComplete}
        aria-label={`Mark ${task.title} as done`}
      />
      <div className="min-w-0 flex-1">
        <span className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpen}
            // Stretched over the row, so a click anywhere opens the task.
            className="min-w-0 truncate rounded-sm text-left font-medium outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {task.title}
          </button>
          <TaskCounts task={task} />
        </span>
        <Link
          href={`/projects/${task.projectId}`}
          className="relative z-10 mt-0.5 inline-flex max-w-full items-center gap-1.5 rounded-sm text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            className={cn("size-2 shrink-0 rounded-sm", PROJECT_COLOR_CLASSES[task.projectColor])}
          />
          <span className="truncate">{task.projectName}</span>
        </Link>
      </div>
      <span className="hidden w-28 shrink-0 sm:block">
        <StatusLabel status={task.status} />
      </span>
      <span className="hidden w-20 shrink-0 sm:block">
        <PriorityLabel priority={task.priority} />
      </span>
      <span className="shrink-0 text-right sm:w-24">
        {task.dueDate && <DueDate date={task.dueDate} status={task.status} />}
      </span>
    </li>
  );
}

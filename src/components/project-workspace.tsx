"use client";

import { useSearchParams } from "next/navigation";
import { startTransition, useTransition } from "react";
import { toast } from "sonner";
import { setProjectArchived } from "@/actions/projects";
import { createTask, moveTask } from "@/actions/tasks";
import type { Status } from "@/lib/constants";
import type { Member, ProjectItem, TaskItem } from "@/lib/types";
import { QuickAdd } from "./quick-add";
import { TaskBoard } from "./task-board";
import { TaskDrawer } from "./task-drawer";
import { TaskList } from "./task-list";
import { Button } from "./ui/button";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { setParam, useTaskChanges } from "./use-task-changes";

function placeAfter(tasks: TaskItem[], taskId: string, status: Status, afterTaskId: string | null) {
  const moving = tasks.find((task) => task.id === taskId);
  if (!moving) return tasks;
  const rest = tasks.filter((task) => task.id !== taskId);
  const above = rest.findIndex((task) => task.id === afterTaskId);
  // With no card above, it goes first: before every other card in the list.
  const position = above === -1 ? Math.min(0, ...rest.map((t) => t.position)) - 1 : rest[above].position;
  rest.splice(above + 1, 0, { ...moving, status, position });
  return rest;
}

export function ProjectWorkspace({
  project,
  tasks: savedTasks,
  members,
}: {
  project: ProjectItem;
  tasks: TaskItem[];
  members: Member[];
}) {
  const params = useSearchParams();
  const view = params.get("view") === "board" ? "board" : "list";
  const [restoring, startRestore] = useTransition();
  const { tasks, change, openTaskId, open, close, update, assign, remove } = useTaskChanges(savedTasks);

  const add = async (title: string, status: Status = "todo") => {
    const result = await createTask({ projectId: project.id, title, status });
    if (!result.ok) toast.error(result.error);
    return result.ok;
  };

  const move = (taskId: string, status: Status, afterTaskId: string | null) =>
    startTransition(async () => {
      change((list) => placeAfter(list, taskId, status, afterTaskId));
      const result = await moveTask({ taskId, status, afterTaskId });
      if (!result.ok) toast.error(result.error);
    });

  const restore = () =>
    startRestore(async () => {
      const result = await setProjectArchived({ projectId: project.id, archived: false });
      if (!result.ok) toast.error(result.error);
    });

  return (
    <div className="flex h-full flex-col">
      {project.archivedAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-sm sm:px-8">
          This project is archived.
          <Button size="sm" variant="outline" onClick={restore} disabled={restoring}>
            Restore project
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 pt-6 pb-4 sm:px-8">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{project.name}</h1>
          {project.description && (
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">{project.description}</p>
          )}
        </div>
        <Tabs value={view} onValueChange={(next) => setParam("view", next === "board" ? next : null, "replace")}>
          <TabsList aria-label="View">
            <TabsTrigger value="list">List</TabsTrigger>
            <TabsTrigger value="board">Board</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {view === "board" ? (
        <div className="min-h-0 flex-1">
          <TaskBoard tasks={tasks} members={members} onOpen={open} onMove={move} onAdd={add} />
        </div>
      ) : (
        <div className="px-4 pb-8 sm:px-8">
          {tasks.length > 0 && <TaskList tasks={tasks} members={members} onOpen={open} />}
          {tasks.length === 0 && (
            <p className="py-6 text-sm text-muted-foreground">
              No tasks yet. Type the first one below and press Enter.
            </p>
          )}
          <div className="mt-1">
            <QuickAdd label="Add task" onAdd={add} />
          </div>
        </div>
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

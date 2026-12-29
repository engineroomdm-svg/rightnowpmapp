"use client";

import { useSearchParams } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { deleteTask, setAssigned, updateTask } from "@/actions/tasks";
import { taskKey } from "@/lib/fetcher";
import type { ActionResult, TaskDetail, TaskItem } from "@/lib/types";
import type { TaskPatch } from "./task-drawer";

/** Updates the URL without a server round trip; useSearchParams picks it up. */
export function setParam(name: string, value: string | null, mode: "push" | "replace") {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(name, value);
  else url.searchParams.delete(name);
  window.history[mode === "push" ? "pushState" : "replaceState"](null, "", url);
}

/** A list of tasks that can be edited, and the one open in the drawer (`?task=`). */
export function useTaskChanges<T extends TaskItem>(savedTasks: T[]) {
  const openTaskId = useSearchParams().get("task");
  const { mutate } = useSWRConfig();
  // Shows changes at once, and falls back to the saved tasks if one fails.
  const [tasks, change] = useOptimistic(savedTasks, (current, update: (tasks: T[]) => T[]) =>
    update(current),
  );

  const open = (taskId: string) => setParam("task", taskId, "push");
  const close = () => setParam("task", null, "replace");

  const save = (
    taskId: string,
    edit: (task: T) => T,
    action: () => Promise<ActionResult<TaskDetail>>,
    onSaved?: () => void,
  ) =>
    startTransition(async () => {
      change((list) => list.map((task) => (task.id === taskId ? edit(task) : task)));
      const result = await action();
      if (result.ok) {
        onSaved?.();
        await mutate(taskKey(taskId), result.data, { revalidate: false });
      } else toast.error(result.error);
    });

  const update = (taskId: string, patch: TaskPatch, onSaved?: () => void) =>
    save(taskId, (task) => ({ ...task, ...patch }), () => updateTask({ taskId, patch }), onSaved);

  const assign = (taskId: string, userId: string, assigned: boolean) =>
    save(
      taskId,
      (task) => {
        const others = task.assigneeIds.filter((id) => id !== userId);
        return { ...task, assigneeIds: assigned ? [...others, userId] : others };
      },
      () => setAssigned({ taskId, userId, assigned }),
    );

  const remove = (taskId: string) =>
    startTransition(async () => {
      close();
      change((list) => list.filter((task) => task.id !== taskId));
      const result = await deleteTask({ taskId });
      if (result.ok) toast.success("Task deleted");
      else toast.error(result.error);
    });

  return { tasks, change, openTaskId, open, close, update, assign, remove };
}

"use server";

import { z } from "zod";
import { after } from "next/server";
import { PRIORITIES, STATUSES } from "@/lib/constants";
import * as attachments from "@/server/services/attachments";
import * as tasks from "@/server/services/tasks";
import { emailLater, runAction } from "./run";

const title = z.string().trim().min(1, "Give the task a title.").max(200, "Keep the title under 200 characters.");
const subtaskTitle = z.string().trim().min(1, "Give the subtask a title.").max(200, "Keep the title under 200 characters.");
const userId = z.string().min(1).max(100);

const createSchema = z.object({
  projectId: z.uuid(),
  title,
  status: z.enum(STATUSES),
  assigneeIds: z.array(userId).max(100).optional(),
});
const updateSchema = z.object({
  taskId: z.uuid(),
  patch: z
    .object({
      title,
      description: z.string().max(10_000, "Keep the description under 10,000 characters."),
      status: z.enum(STATUSES),
      priority: z.enum(PRIORITIES),
      dueDate: z.iso.date("Enter a valid due date.").nullable(),
    })
    .partial()
    .refine((patch) => Object.values(patch).some((v) => v !== undefined), "Nothing to change."),
});
const assignSchema = z.object({ taskId: z.uuid(), userId, assigned: z.boolean() });
const moveSchema = z.object({
  taskId: z.uuid(),
  status: z.enum(STATUSES),
  afterTaskId: z.uuid().nullable(),
});
const taskIdSchema = z.object({ taskId: z.uuid() });
const addSubtaskSchema = z.object({ taskId: z.uuid(), title: subtaskTitle });
const updateSubtaskSchema = z.object({ subtaskId: z.uuid(), completed: z.boolean() });
const subtaskIdSchema = z.object({ subtaskId: z.uuid() });
const commentIdSchema = z.object({ commentId: z.uuid() });
const commentSchema = z.object({
  taskId: z.uuid(),
  body: z.string().trim().min(1, "Write a comment first.").max(5000, "Keep the comment under 5,000 characters."),
});

export async function createTask(input: z.input<typeof createSchema>) {
  return runAction(createSchema, input, async (ctx, data) => {
    const { taskId, notifications } = await tasks.createTask(ctx, data);
    emailLater(notifications);
    return { taskId };
  });
}

export async function updateTask(input: z.input<typeof updateSchema>) {
  return runAction(updateSchema, input, async (ctx, { taskId, patch }) => {
    emailLater(await tasks.updateTask(ctx, taskId, patch));
    return tasks.getTaskDetail(ctx, taskId);
  });
}

export async function setAssigned(input: z.input<typeof assignSchema>) {
  return runAction(assignSchema, input, async (ctx, { taskId, userId, assigned }) => {
    emailLater(await tasks.setAssigned(ctx, taskId, userId, assigned));
    return tasks.getTaskDetail(ctx, taskId);
  });
}

export async function moveTask(input: z.input<typeof moveSchema>) {
  return runAction(moveSchema, input, async (ctx, { taskId, status, afterTaskId }) => {
    emailLater(await tasks.moveTask(ctx, taskId, status, afterTaskId));
  });
}

export async function deleteTask(input: z.input<typeof taskIdSchema>) {
  return runAction(taskIdSchema, input, async (ctx, { taskId }) => {
    const files = await attachments.listFiles(ctx, taskId);
    await tasks.deleteTask(ctx, taskId);
    if (files.length) after(() => attachments.removeFiles(files));
  });
}

export async function addSubtask(input: z.input<typeof addSubtaskSchema>) {
  return runAction(addSubtaskSchema, input, async (ctx, data) => {
    await tasks.addSubtask(ctx, data.taskId, data.title);
    return tasks.getTaskDetail(ctx, data.taskId);
  });
}

export async function updateSubtask(input: z.input<typeof updateSubtaskSchema>) {
  return runAction(updateSubtaskSchema, input, async (ctx, { subtaskId, ...patch }) =>
    tasks.getTaskDetail(ctx, await tasks.updateSubtask(ctx, subtaskId, patch)),
  );
}

export async function deleteSubtask(input: z.input<typeof subtaskIdSchema>) {
  return runAction(subtaskIdSchema, input, async (ctx, { subtaskId }) =>
    tasks.getTaskDetail(ctx, await tasks.deleteSubtask(ctx, subtaskId)),
  );
}

export async function addComment(input: z.input<typeof commentSchema>) {
  return runAction(commentSchema, input, async (ctx, { taskId, body }) => {
    emailLater(await tasks.addComment(ctx, taskId, body));
    return tasks.getTaskDetail(ctx, taskId);
  });
}

export async function deleteComment(input: z.input<typeof commentIdSchema>) {
  return runAction(commentIdSchema, input, async (ctx, { commentId }) =>
    tasks.getTaskDetail(ctx, await tasks.deleteComment(ctx, commentId)),
  );
}

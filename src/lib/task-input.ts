import { z } from "zod";

// The limits on what people can enter for a task, in the app and through MCP.

export const taskTitle = z
  .string()
  .trim()
  .min(1, "Give the task a title.")
  .max(200, "Keep the title under 200 characters.");
export const taskDescription = z.string().max(10_000, "Keep the description under 10,000 characters.");
export const dueDate = z.iso.date("Enter a valid due date.");
export const commentBody = z
  .string()
  .trim()
  .min(1, "Write a comment first.")
  .max(5000, "Keep the comment under 5,000 characters.");
export const userId = z.string().min(1).max(100);

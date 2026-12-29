"use server";

import { z } from "zod";
import { PROJECT_COLORS } from "@/lib/constants";
import * as projects from "@/server/services/projects";
import { runAction } from "./run";

const fields = {
  name: z.string().trim().min(1, "Give the project a name.").max(80, "Keep the name under 80 characters."),
  description: z.string().trim().max(500, "Keep the description under 500 characters."),
  color: z.enum(PROJECT_COLORS),
};
const createSchema = z.object(fields);
const updateSchema = z.object({ projectId: z.uuid(), ...fields });
const archiveSchema = z.object({ projectId: z.uuid(), archived: z.boolean() });

export async function createProject(input: z.input<typeof createSchema>) {
  return runAction(createSchema, input, projects.createProject);
}

export async function updateProject(input: z.input<typeof updateSchema>) {
  return runAction(updateSchema, input, (ctx, { projectId, ...data }) =>
    projects.updateProject(ctx, projectId, data),
  );
}

export async function setProjectArchived(input: z.input<typeof archiveSchema>) {
  return runAction(archiveSchema, input, (ctx, { projectId, archived }) =>
    projects.setProjectArchived(ctx, projectId, archived),
  );
}

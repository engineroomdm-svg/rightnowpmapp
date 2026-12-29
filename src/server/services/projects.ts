import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { projects } from "@/db/schema";
import type { ProjectColor } from "@/lib/constants";
import type { ProjectItem } from "@/lib/types";
import type { OrgContext } from "../auth";
import { NotFoundError } from "../errors";

type ProjectInput = { name: string; description: string; color: ProjectColor };

function toItem(row: typeof projects.$inferSelect): ProjectItem {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color,
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

const owned = (ctx: OrgContext, projectId: string) =>
  and(eq(projects.id, projectId), eq(projects.orgId, ctx.orgId));

export async function listProjects(ctx: OrgContext): Promise<ProjectItem[]> {
  const rows = await getDb()
    .select()
    .from(projects)
    .where(eq(projects.orgId, ctx.orgId))
    .orderBy(asc(projects.createdAt));
  // Sorted here, not in SQL, because the database collation may put lowercase names last.
  return rows.map(toItem).sort((a, b) => byName.compare(a.name, b.name));
}

export async function getProject(ctx: OrgContext, projectId: string): Promise<ProjectItem | null> {
  const [row] = await getDb().select().from(projects).where(owned(ctx, projectId));
  return row ? toItem(row) : null;
}

export async function createProject(ctx: OrgContext, input: ProjectInput): Promise<ProjectItem> {
  const [row] = await getDb()
    .insert(projects)
    .values({ ...input, orgId: ctx.orgId, createdBy: ctx.userId })
    .returning();
  return toItem(row);
}

export async function updateProject(ctx: OrgContext, projectId: string, input: ProjectInput) {
  const rows = await getDb().update(projects).set(input).where(owned(ctx, projectId)).returning();
  if (!rows.length) throw new NotFoundError("Project not found.");
}

export async function setProjectArchived(ctx: OrgContext, projectId: string, archived: boolean) {
  const rows = await getDb()
    .update(projects)
    .set({ archivedAt: archived ? new Date() : null })
    .where(owned(ctx, projectId))
    .returning();
  if (!rows.length) throw new NotFoundError("Project not found.");
}

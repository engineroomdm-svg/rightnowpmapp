import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { ProjectWorkspace } from "@/components/project-workspace";
import { requireOrg } from "@/server/auth";
import { getMembers } from "@/server/members";
import { getProject } from "@/server/services/projects";
import { listTasks } from "@/server/services/tasks";

type Props = PageProps<"/projects/[projectId]">;

const loadProject = cache(async (projectId: string) => {
  const ctx = await requireOrg();
  const project = z.uuid().safeParse(projectId).success ? await getProject(ctx, projectId) : null;
  if (!project) notFound();
  return { ctx, project };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { project } = await loadProject((await params).projectId);
  return { title: project.name };
}

export default async function ProjectPage({ params }: Props) {
  const { ctx, project } = await loadProject((await params).projectId);
  const [tasks, members] = await Promise.all([
    listTasks(ctx, project.id),
    getMembers(ctx.orgId),
  ]);
  return (
    <ProjectWorkspace key={project.id} project={project} tasks={tasks} members={members} />
  );
}

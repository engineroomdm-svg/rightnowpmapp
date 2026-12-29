import Link from "next/link";
import { NewProjectButton } from "@/components/project-dialog";
import { PROJECT_COLOR_CLASSES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { requireOrg } from "@/server/auth";
import { listProjects } from "@/server/services/projects";
import { countTasks } from "@/server/services/tasks";

export const metadata = { title: "Projects" };

export default async function OverviewPage() {
  const ctx = await requireOrg();
  const [all, counts] = await Promise.all([listProjects(ctx), countTasks(ctx)]);
  const projects = all.filter((project) => !project.archivedAt);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
        {projects.length > 0 && <NewProjectButton />}
      </div>

      {projects.length === 0 ? (
        <div className="rounded-lg border border-dashed px-6 py-16 text-center">
          <h2 className="font-medium">No projects yet</h2>
          <p className="mx-auto mt-1 mb-5 max-w-sm text-sm text-muted-foreground">
            Create a project to start adding tasks. Everyone in your team will see it.
          </p>
          <NewProjectButton />
        </div>
      ) : (
        <ul className="divide-y rounded-lg border">
          {projects.map((project) => {
            const { total, done } = counts.get(project.id) ?? { total: 0, done: 0 };
            return (
              <li key={project.id}>
                <Link
                  href={`/projects/${project.id}`}
                  className="flex items-center gap-4 px-4 py-4 outline-none hover:bg-accent/60 focus-visible:bg-accent"
                >
                  <span
                    className={cn("size-3 shrink-0 rounded-sm", PROJECT_COLOR_CLASSES[project.color])}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{project.name}</span>
                    {project.description && (
                      <span className="block truncate text-sm text-muted-foreground">
                        {project.description}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                    {total === 0 ? "No tasks" : `${done} of ${total} done`}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

import { AppShell } from "@/components/app-shell";
import { requireOrg } from "@/server/auth";
import { listProjects } from "@/server/services/projects";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireOrg();
  const projects = await listProjects(ctx);
  return (
    <AppShell key={ctx.orgId} orgId={ctx.orgId} projects={projects}>
      {children}
    </AppShell>
  );
}

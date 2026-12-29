import { redirect } from "next/navigation";
import { requireOrg } from "@/server/auth";

/** Target of links in emails. src/proxy.ts switches to the team in the URL first. */
export default async function OpenTaskPage({
  params,
}: PageProps<"/go/[orgId]/[projectId]/[taskId]">) {
  const { orgId, projectId, taskId } = await params;
  const ctx = await requireOrg();
  if (ctx.orgId === orgId) {
    redirect(`/projects/${encodeURIComponent(projectId)}?task=${encodeURIComponent(taskId)}`);
  }
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-lg font-semibold">This task is in another team</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Switch to that team from the menu at the top of the sidebar, then open the link again. If
        you don&apos;t see the team there, ask one of its admins to invite you.
      </p>
    </div>
  );
}

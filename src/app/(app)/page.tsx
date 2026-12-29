import { MyTasks } from "@/components/my-tasks";
import { requireOrg } from "@/server/auth";
import { getMembers } from "@/server/members";
import { listMyTasks } from "@/server/services/tasks";

export const metadata = { title: "My Tasks" };

export default async function MyTasksPage() {
  const ctx = await requireOrg();
  const [tasks, members] = await Promise.all([listMyTasks(ctx), getMembers(ctx.orgId)]);
  return (
    <MyTasks
      userId={ctx.userId}
      tasks={tasks}
      members={members}
      serverDate={new Date().toISOString().slice(0, 10)}
    />
  );
}

import { z } from "zod";
import { getOrgContext } from "@/server/auth";
import { NotFoundError } from "@/server/errors";
import { getTaskDetail } from "@/server/services/tasks";

export async function GET(_request: Request, { params }: RouteContext<"/api/tasks/[taskId]">) {
  const ctx = await getOrgContext();
  if (!ctx) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { taskId } = await params;
  try {
    if (!z.uuid().safeParse(taskId).success) throw new NotFoundError();
    return Response.json(await getTaskDetail(ctx, taskId));
  } catch (error) {
    if (error instanceof NotFoundError) {
      return Response.json({ error: "Task not found" }, { status: 404 });
    }
    throw error;
  }
}

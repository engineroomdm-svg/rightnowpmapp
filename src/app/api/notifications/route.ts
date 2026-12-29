import { getOrgContext } from "@/server/auth";
import { getNotificationFeed } from "@/server/services/notifications";

export async function GET() {
  const ctx = await getOrgContext();
  if (!ctx) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json(await getNotificationFeed(ctx));
}

import "server-only";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { z } from "zod";
import type { ActionResult } from "@/lib/types";
import { getOrgContext, type OrgContext } from "@/server/auth";
import { sendNotificationEmails } from "@/server/email";
import { AppError } from "@/server/errors";
import type { NotificationRow } from "@/server/services/notifications";

/**
 * Every server action goes through here: it checks the session and the team,
 * validates the input, and turns failures into a message the UI can show.
 */
export async function runAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  handler: (ctx: OrgContext, data: z.output<S>) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    const ctx = await getOrgContext();
    if (!ctx) return { ok: false, error: "Your session has ended. Sign in again to continue." };
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "That input isn't valid." };
    }
    const data = await handler(ctx, parsed.data);
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    console.error("Action failed:", error);
    return { ok: false, error: "Something went wrong and your change wasn't saved. Try again." };
  }
}

export function emailLater(rows: NotificationRow[]) {
  if (rows.length) after(() => sendNotificationEmails(rows));
}

"use server";

import { z } from "zod";
import { sendInvitationReminder } from "@/server/services/invitations";
import { runAction } from "./run";

const reminderSchema = z.object({ invitationId: z.string().regex(/^orginv_\w+$/) });

export async function sendReminder(input: z.input<typeof reminderSchema>) {
  return runAction(reminderSchema, input, (ctx, { invitationId }) =>
    sendInvitationReminder(ctx, invitationId),
  );
}

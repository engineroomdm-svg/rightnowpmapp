"use server";

import { z } from "zod";
import * as notifications from "@/server/services/notifications";
import { runAction } from "./run";

const readSchema = z.object({ notificationId: z.uuid().optional() });
const alertsSchema = z.object({ emailAlerts: z.boolean() });

/** Marks one notification read, or every one of them when no id is given. */
export async function markNotificationsRead(input: z.input<typeof readSchema>) {
  return runAction(readSchema, input, async (ctx, { notificationId }) => {
    await notifications.markNotificationsRead(ctx, notificationId);
    return notifications.getNotificationFeed(ctx);
  });
}

export async function setEmailAlerts(input: z.input<typeof alertsSchema>) {
  return runAction(alertsSchema, input, (ctx, { emailAlerts }) =>
    notifications.setEmailAlerts(ctx.userId, emailAlerts),
  );
}

import "server-only";
import { eq, inArray } from "drizzle-orm";
import { Resend } from "resend";
import { getDb } from "@/db";
import { projects, tasks } from "@/db/schema";
import { describeNotification } from "@/lib/notification-text";
import { appUrl } from "./app-url";
import { getEmailAddresses } from "./members";
import { getEmailOptOuts, type NotificationRow } from "./services/notifications";

const BATCH_SIZE = 100;

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

export function renderEmail(
  row: Pick<NotificationRow, "type" | "data" | "orgId" | "taskId">,
  task: { title: string; projectId: string; projectName: string },
) {
  const base = appUrl();
  const url = `${base}/go/${row.orgId}/${task.projectId}/${row.taskId}`;
  // People without a name in Clerk are shown by email address. Spam filters treat an
  // address in the subject that isn't the sender's as phishing, so keep only "pjw".
  const actor = row.data.actorName.replace(/^([^\s@]+)@\S+$/, "$1");
  const summary = `${actor} ${describeNotification(row.type, row.data)}`;
  const quote = row.data.excerpt;
  const subject = `${summary}: ${task.title}`.replace(/\s+/g, " ").slice(0, 200);
  return {
    subject,
    text: [
      `${summary}:`,
      `${task.title} (${task.projectName})`,
      ...(quote ? ["", quote] : []),
      "",
      `Open task: ${url}`,
      "",
      `Turn off email alerts: ${base}/settings`,
    ].join("\n"),
    html: `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f3f6f7;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d2b30">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dfe6e8;border-radius:8px;padding:28px">
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(summary)}</p>
<p style="margin:0;font-size:18px;font-weight:600;line-height:1.4">${escapeHtml(task.title)}</p>
<p style="margin:4px 0 0;font-size:13px;color:#5d6c72">${escapeHtml(task.projectName)}</p>
${quote ? `<p style="margin:20px 0 0;padding:12px 14px;background:#f3f6f7;border-radius:6px;font-size:14px;line-height:1.5;white-space:pre-wrap">${escapeHtml(quote)}</p>` : ""}
<p style="margin:24px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#156874;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:6px">Open task</a></p>
</div>
<p style="max-width:520px;margin:16px auto 0;font-size:12px;color:#5d6c72;text-align:center">You can <a href="${escapeHtml(base)}/settings" style="color:#5d6c72">turn off email alerts</a> in Settings.</p>
</body></html>`,
  };
}

/**
 * Emails saved notifications to recipients who have alerts on. Runs after the
 * response is sent and never throws: the in-app notification is already stored.
 */
export async function sendNotificationEmails(rows: NotificationRow[]) {
  if (!rows.length) return;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    console.warn("Email skipped: set RESEND_API_KEY and EMAIL_FROM to send notification emails.");
    return;
  }
  try {
    const recipientIds = [...new Set(rows.map((row) => row.recipientId))];
    const optedOut = await getEmailOptOuts(recipientIds);
    const wanted = rows.filter((row) => !optedOut.has(row.recipientId));
    if (!wanted.length) return;

    const [emails, taskRows] = await Promise.all([
      getEmailAddresses([...new Set(wanted.map((row) => row.recipientId))]),
      getDb()
        .select({
          id: tasks.id,
          title: tasks.title,
          projectId: tasks.projectId,
          projectName: projects.name,
        })
        .from(tasks)
        .innerJoin(projects, eq(projects.id, tasks.projectId))
        .where(inArray(tasks.id, [...new Set(wanted.map((row) => row.taskId))])),
    ]);
    const tasksById = new Map(taskRows.map((task) => [task.id, task]));
    const messages = wanted.flatMap((row) => {
      const to = emails.get(row.recipientId);
      const task = tasksById.get(row.taskId);
      return to && task ? [{ from, to, ...renderEmail(row, task) }] : [];
    });

    const resend = new Resend(apiKey);
    for (let i = 0; i < messages.length; i += BATCH_SIZE) {
      const { error } = await resend.batch.send(messages.slice(i, i + BATCH_SIZE), {
        idempotencyKey: `notifications/${wanted[0].id}/${i}`,
      });
      if (error) console.error("Resend rejected notification emails:", error.name, error.message);
    }
  } catch (error) {
    console.error("Sending notification emails failed:", error);
  }
}

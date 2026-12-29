"use client";

import { useOrganization } from "@clerk/nextjs";
import { useState } from "react";
import { sendReminder } from "@/actions/invitations";
import { timeAgo } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

/** Shown inside Clerk's team window, so results appear here: toasts would be behind it. */
export function PendingInvites() {
  const { invitations } = useOrganization({ invitations: { infinite: true, pageSize: 50 } });
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const pending = invitations?.data ?? [];

  const remind = async (id: string, email: string) => {
    setSendingId(id);
    setMessage(null);
    try {
      const result = await sendReminder({ invitationId: id });
      setMessage(
        result.ok ? { ok: true, text: `Reminder sent to ${email}.` } : { ok: false, text: result.error },
      );
      await invitations?.revalidate?.();
    } catch {
      setMessage({ ok: false, text: "Couldn't reach the app. Check your connection and the list below." });
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div className="font-sans text-sm text-foreground">
      <h1 className="text-base font-semibold">Pending invites</h1>
      <p className="mt-1 text-muted-foreground">
        A reminder emails a new invite link, and the earlier link stops working.
      </p>
      <p
        role="status"
        className={cn("mt-4 empty:hidden", message && !message.ok && "text-destructive")}
      >
        {message?.text}
      </p>
      {pending.length > 0 ? (
        <ul className="mt-4 divide-y rounded-lg border">
          {pending.map((invitation) => (
            <li key={invitation.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{invitation.emailAddress}</p>
                <p className="text-muted-foreground">
                  Last sent: {timeAgo(invitation.createdAt.toISOString())}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={sendingId !== null}
                aria-label={`Send reminder to ${invitation.emailAddress}`}
                onClick={() => remind(invitation.id, invitation.emailAddress)}
              >
                {sendingId === invitation.id ? "Sending…" : "Send reminder"}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-muted-foreground">
          {invitations?.isError
            ? "The invites couldn't be loaded. Close this window and try again."
            : !invitations || invitations.isLoading
              ? "Loading…"
              : "Nobody has an invite waiting."}
        </p>
      )}
      {invitations?.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          disabled={invitations.isFetching}
          onClick={() => invitations.fetchNext()}
        >
          Show more
        </Button>
      )}
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { sendReminder } from "@/actions/invitations";
import { timeAgo } from "@/lib/dates";
import type { UnansweredInvite } from "@/lib/types";
import { Button } from "./ui/button";

export function InviteList({ invites }: { invites: UnansweredInvite[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [sendingId, setSendingId] = useState<string | null>(null);

  const remind = ({ id, email }: UnansweredInvite) => {
    setSendingId(id);
    startTransition(async () => {
      try {
        const result = await sendReminder({ invitationId: id });
        if (result.ok) toast.success(`Reminder sent to ${email}`);
        else {
          toast.error(result.error);
          // The invite may have been answered or cancelled since the list loaded.
          router.refresh();
        }
      } catch {
        toast.error("Couldn't reach the app. Refresh the page to see if the reminder was sent.");
      }
    });
  };

  if (!invites.length) {
    return (
      <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
        Nobody has an invite waiting. To invite someone, open the team menu at the top of the
        sidebar, then Manage, then Members.
      </p>
    );
  }
  return (
    <ul className="divide-y rounded-lg border">
      {invites.map((invite) => (
        <li
          key={invite.id}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm"
        >
          <div className="min-w-0">
            <p className="truncate font-medium">{invite.email}</p>
            {/* The server's clock and time zone can differ from the viewer's. */}
            <p className="text-muted-foreground" suppressHydrationWarning>
              Invited as {invite.isAdmin ? "admin" : "member"}. Last sent: {timeAgo(invite.sentAt)}
              {invite.expired && ". Link expired"}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            aria-label={`Send reminder now to ${invite.email}`}
            onClick={() => remind(invite)}
          >
            {pending && sendingId === invite.id ? "Sending…" : "Send reminder now"}
          </Button>
        </li>
      ))}
    </ul>
  );
}

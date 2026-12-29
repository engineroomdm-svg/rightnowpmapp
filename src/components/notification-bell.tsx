"use client";

import { BellIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { markNotificationsRead } from "@/actions/notifications";
import { timeAgo } from "@/lib/dates";
import { fetcher } from "@/lib/fetcher";
import { describeNotification } from "@/lib/notification-text";
import type { NotificationFeed, NotificationItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

export function NotificationBell({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // The org is part of the key so switching teams never shows the old team's list.
  const { data, error, mutate } = useSWR<NotificationFeed>(
    ["/api/notifications", orgId],
    ([url]: [string]) => fetcher<NotificationFeed>(url),
    { refreshInterval: 30_000 },
  );
  const unread = data?.unreadCount ?? 0;

  const markRead = async (notificationId?: string) => {
    const result = await markNotificationsRead({ notificationId });
    if (result.ok) await mutate(result.data, { revalidate: false });
    else toast.error(result.error);
  };

  const openTask = (item: NotificationItem) => {
    setOpen(false);
    router.push(`/projects/${item.projectId}?task=${item.taskId}`);
    if (!item.readAt) void markRead(item.id);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void mutate();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <BellIcon className="size-5" />
          {unread > 0 && (
            <span className="absolute top-0.5 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.6875rem] leading-none font-semibold text-white tabular-nums">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <div className="flex h-12 items-center justify-between border-b px-4">
          <h2 className="font-medium">Notifications</h2>
          <Button variant="ghost" size="sm" className="-mr-2" disabled={!unread} onClick={() => markRead()}>
            Mark all read
          </Button>
        </div>
        {!data ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {error ? "Notifications didn't load. Close this and try again." : "Loading…"}
          </p>
        ) : data.items.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            You&apos;ll hear here when a teammate assigns you a task, moves it, or comments.
          </p>
        ) : (
          <ul className="max-h-[min(28rem,70dvh)] divide-y overflow-y-auto">
            {data.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => openTask(item)}
                  className="flex w-full gap-3 px-4 py-3 text-left text-sm outline-none hover:bg-accent/60 focus-visible:bg-accent"
                >
                  <span
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      item.readAt ? "bg-transparent" : "bg-primary",
                    )}
                  >
                    {!item.readAt && <span className="sr-only">Unread</span>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block">
                      <span className="font-medium">{item.data.actorName}</span>{" "}
                      {describeNotification(item.type, item.data)}
                    </span>
                    <span className="mt-0.5 block truncate font-medium">{item.taskTitle}</span>
                    {item.data.excerpt && (
                      <span className="mt-0.5 line-clamp-2 block text-muted-foreground">
                        {item.data.excerpt}
                      </span>
                    )}
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {timeAgo(item.createdAt)} in {item.projectName}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

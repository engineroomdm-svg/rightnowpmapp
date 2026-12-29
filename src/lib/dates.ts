import { useSyncExternalStore } from "react";

/** Formats a YYYY-MM-DD calendar date. The year shows only when it isn't this year. */
export function formatDueDate(date: string, today: string | null) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: today && date.slice(0, 4) !== today.slice(0, 4) ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function localToday() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function onMinute(callback: () => void) {
  const timer = setInterval(callback, 60_000);
  return () => clearInterval(timer);
}

/** Today in the viewer's time zone. Null on the server, which doesn't know it. */
export function useToday() {
  return useSyncExternalStore(onMinute, localToday, () => null);
}

const relative = new Intl.RelativeTimeFormat("en-US", { numeric: "auto", style: "short" });

export function timeAgo(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return relative.format(-minutes, "minute");
  if (minutes < 60 * 24) return relative.format(-Math.round(minutes / 60), "hour");
  if (minutes < 60 * 24 * 7) return relative.format(-Math.round(minutes / 1440), "day");
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(iso));
}

"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { setEmailAlerts } from "@/actions/notifications";
import { Label } from "./ui/label";
import { Switch } from "./ui/switch";

export function EmailAlertsToggle({ initial }: { initial: boolean }) {
  const [enabled, setEnabled] = useOptimistic(initial);
  const [, startTransition] = useTransition();

  const change = (emailAlerts: boolean) =>
    startTransition(async () => {
      setEnabled(emailAlerts);
      const result = await setEmailAlerts({ emailAlerts });
      if (result.ok) toast.success(emailAlerts ? "Email alerts are on" : "Email alerts are off");
      else toast.error(result.error);
    });

  return (
    <div className="flex items-start justify-between gap-6 rounded-lg border p-4">
      <div>
        <Label htmlFor="email-alerts">Email alerts</Label>
        <p id="email-alerts-help" className="mt-1.5 text-sm text-muted-foreground">
          Get an email when a teammate assigns you a task, changes the status of a task you follow,
          or comments on it. Notifications in the app stay on either way.
        </p>
      </div>
      <Switch
        id="email-alerts"
        aria-describedby="email-alerts-help"
        checked={enabled}
        onCheckedChange={change}
      />
    </div>
  );
}

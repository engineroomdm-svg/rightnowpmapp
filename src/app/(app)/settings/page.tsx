import { EmailAlertsToggle } from "@/components/email-alerts-toggle";
import { requireOrg } from "@/server/auth";
import { getEmailAlerts } from "@/server/services/notifications";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { userId } = await requireOrg();
  const emailAlerts = await getEmailAlerts(userId);
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-8">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Settings</h1>
      <h2 className="mb-3 font-medium">Notifications</h2>
      <EmailAlertsToggle initial={emailAlerts} />
    </div>
  );
}

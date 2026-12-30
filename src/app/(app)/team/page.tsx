import { InviteList } from "@/components/invite-list";
import { MemberAvatar } from "@/components/member-avatar";
import { isOrgAdmin, requireOrg } from "@/server/auth";
import { fetchTeam } from "@/server/members";
import { listUnansweredInvites } from "@/server/services/invitations";

export const metadata = { title: "Team" };

export default async function TeamPage() {
  const ctx = await requireOrg();
  const [members, unanswered, admin] = await Promise.all([
    fetchTeam(ctx.orgId),
    listUnansweredInvites(ctx),
    isOrgAdmin(),
  ]);
  // Someone can also join without using their invite, such as when an admin adds them.
  const joined = new Set(members.map((member) => member.email.toLowerCase()));
  const invites = unanswered.filter((invite) => !joined.has(invite.email.toLowerCase()));

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-8">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Team</h1>
      {admin && (
        <section className="mb-8">
          <h2 className="font-medium">Waiting for a reply ({invites.length})</h2>
          <p className="mt-1 mb-3 text-sm text-muted-foreground">
            A reminder emails a new invite link, and the earlier link stops working.
          </p>
          <InviteList invites={invites} />
        </section>
      )}
      <section>
        <h2 className="mb-3 font-medium">Members ({members.length})</h2>
        <ul className="divide-y rounded-lg border">
          {members.map((member) => (
            <li key={member.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              <MemberAvatar member={member} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {member.name}
                  {member.id === ctx.userId && " (you)"}
                </p>
                {member.email !== member.name && (
                  <p className="truncate text-muted-foreground">{member.email}</p>
                )}
              </div>
              <span className="shrink-0 text-muted-foreground">
                {member.isAdmin ? "Admin" : "Member"}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

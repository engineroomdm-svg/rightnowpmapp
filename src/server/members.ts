import "server-only";
import { cache } from "react";
import { clerkClient } from "@clerk/nextjs/server";
import { unstable_cache } from "next/cache";
import type { Member, TeamMember } from "@/lib/types";

const PAGE_SIZE = 500;

/** The team straight from Clerk, by name. Use getMembers unless email or role is needed. */
export async function fetchTeam(orgId: string): Promise<TeamMember[]> {
  const clerk = await clerkClient();
  const members: TeamMember[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await clerk.organizations.getOrganizationMembershipList({
      organizationId: orgId,
      limit: PAGE_SIZE,
      offset,
    });
    for (const { publicUserData: user, role } of page.data) {
      if (!user) continue;
      members.push({
        id: user.userId,
        name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.identifier,
        imageUrl: user.hasImage ? user.imageUrl : null,
        email: user.identifier,
        isAdmin: role === "org:admin",
      });
    }
    if (page.data.length < PAGE_SIZE) break;
  }
  return members.sort((a, b) => a.name.localeCompare(b.name));
}

async function fetchMembers(orgId: string): Promise<Member[]> {
  return (await fetchTeam(orgId)).map(({ id, name, imageUrl }) => ({ id, name, imageUrl }));
}

/** The team's members from Clerk, cached for a minute to stay under its rate limits. */
export const getMembers = cache((orgId: string) =>
  unstable_cache(fetchMembers, ["org-members"], { revalidate: 60 })(orgId),
);

/** Primary email address of each user that has one. */
export async function getEmailAddresses(userIds: string[]): Promise<Map<string, string>> {
  const clerk = await clerkClient();
  const emails = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 100) {
    const { data } = await clerk.users.getUserList({ userId: userIds.slice(i, i + 100), limit: 100 });
    for (const user of data) {
      const email = user.primaryEmailAddress?.emailAddress;
      if (email) emails.set(user.id, email);
    }
  }
  return emails;
}

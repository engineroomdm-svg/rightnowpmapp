import "server-only";
import type { OrganizationInvitation } from "@clerk/backend";
import { clerkClient } from "@clerk/nextjs/server";
import type { UnansweredInvite } from "@/lib/types";
import { appUrl } from "../app-url";
import { isOrgAdmin, type OrgContext } from "../auth";
import { AppError } from "../errors";

const PAGE_SIZE = 500;

/**
 * Invites still waiting for an answer, for admins only. Each address counts once, by
 * its newest invite, because every reminder leaves an old one behind. The order is by
 * address so that sending a reminder doesn't move someone else's button under the pointer.
 */
export async function listUnansweredInvites(ctx: OrgContext): Promise<UnansweredInvite[]> {
  if (!(await isOrgAdmin())) return [];
  const { organizations } = await clerkClient();
  const newest = new Map<string, OrganizationInvitation>();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data } = await organizations.getOrganizationInvitationList({
      organizationId: ctx.orgId,
      status: ["pending", "accepted", "revoked", "expired"],
      limit: PAGE_SIZE,
      offset,
    });
    for (const invitation of data) {
      const email = invitation.emailAddress.toLowerCase();
      const seen = newest.get(email);
      if (!seen || invitation.createdAt > seen.createdAt) newest.set(email, invitation);
    }
    if (data.length < PAGE_SIZE) break;
  }
  return [...newest.values()]
    .filter(({ status }) => status === "pending" || status === "expired")
    .sort((a, b) => a.emailAddress.localeCompare(b.emailAddress))
    .map((invitation) => ({
      id: invitation.id,
      email: invitation.emailAddress,
      isAdmin: invitation.role === "org:admin",
      sentAt: new Date(invitation.createdAt).toISOString(),
      expired: invitation.status === "expired",
    }));
}

/**
 * Emails an unanswered invitation again. Clerk has no way to resend one, so this
 * replaces it: the old link stops working and a new one, which leads into this
 * app, is sent to the same address with the same role.
 */
export async function sendInvitationReminder(ctx: OrgContext, invitationId: string) {
  if (!(await isOrgAdmin())) throw new AppError("Only team admins can send reminders.");
  const { organizations } = await clerkClient();
  const invitation = await organizations.getOrganizationInvitation({
    organizationId: ctx.orgId,
    invitationId,
  });
  const expired = invitation.status === "expired";
  if (invitation.status !== "pending" && !expired) {
    throw new AppError("This invite is no longer pending, so no reminder was sent.");
  }
  // An expired link is already dead, so there is nothing to cancel.
  if (!expired) {
    await organizations.revokeOrganizationInvitation({
      organizationId: ctx.orgId,
      invitationId,
      requestingUserId: ctx.userId,
    });
  }
  try {
    await organizations.createOrganizationInvitation({
      organizationId: ctx.orgId,
      emailAddress: invitation.emailAddress,
      role: invitation.role,
      inviterUserId: ctx.userId,
      publicMetadata: invitation.publicMetadata,
      privateMetadata: invitation.privateMetadata,
      redirectUrl: `${appUrl()}/accept-invitation`,
    });
  } catch (error) {
    console.error("Creating the invitation for a reminder failed:", error);
    if (expired) throw new AppError("The reminder couldn't be sent. Refresh the page and try again.");
    throw new AppError(
      `The reminder couldn't be sent, and the old invite was cancelled. Invite ${invitation.emailAddress} again from the team menu, under Manage, then Members.`,
    );
  }
}

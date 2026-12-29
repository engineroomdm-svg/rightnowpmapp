import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { appUrl } from "../app-url";
import { isOrgAdmin, type OrgContext } from "../auth";
import { AppError } from "../errors";

/**
 * Emails a pending invitation again. Clerk has no way to resend one, so this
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
  if (invitation.status !== "pending") {
    throw new AppError("This invite is no longer pending, so no reminder was sent.");
  }
  await organizations.revokeOrganizationInvitation({
    organizationId: ctx.orgId,
    invitationId,
    requestingUserId: ctx.userId,
  });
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
    console.error("Replacing an invitation failed after the old one was cancelled:", error);
    throw new AppError(
      `The reminder couldn't be sent, and the old invite was cancelled. Invite ${invitation.emailAddress} again under Members.`,
    );
  }
}

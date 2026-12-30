import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { isClerkAuthInfo, type McpAuthOptions } from "@clerk/mcp-tools/next";
import type { ServerContext } from "@modelcontextprotocol/server";
import { appUrl } from "../app-url";
import type { OrgContext } from "../auth";
import { AppError } from "../errors";

/** Shared by the endpoint and its metadata, which have to agree on the address and scopes. */
export const mcpAuthOptions = () =>
  ({
    // Clerk only accepts a token here if it was issued for exactly this address.
    resourceUrl: `${appUrl()}/mcp`,
    // Makes Clerk ask which team to connect.
    challengeScopes: ["user:org:read"],
    discoverable: false,
    reporting: false,
  }) satisfies McpAuthOptions;

/**
 * The person and team behind a tool call. A token keeps the team picked when
 * connecting even after its owner leaves that team, so membership is checked
 * with Clerk on every call.
 */
export async function getMcpContext(ctx: ServerContext): Promise<OrgContext> {
  const authInfo = ctx.http?.authInfo;
  if (!isClerkAuthInfo(authInfo)) throw new AppError("Sign in to RightNow Projects first.");
  const { userId, auth } = authInfo.extra;
  const chosen = (auth as { orgId?: string | null } | undefined)?.orgId;

  const clerk = await clerkClient();
  const { data } = await clerk.users.getOrganizationMembershipList({ userId, limit: 100 });
  const orgIds = data.map((membership) => membership.organization.id);

  if (chosen) {
    if (orgIds.includes(chosen)) return { userId, orgId: chosen };
    throw new AppError("You're no longer a member of the team this connection was set up for.");
  }
  if (orgIds.length === 1) return { userId, orgId: orgIds[0] };
  throw new AppError(
    orgIds.length
      ? "You're in more than one team. Disconnect RightNow Projects, connect it again and choose a team."
      : "You aren't in a team yet. Join one in RightNow Projects first.",
  );
}

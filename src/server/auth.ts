import "server-only";
import { cache } from "react";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

export type OrgContext = { userId: string; orgId: string };

/** For pages: sends the visitor to sign in, or to pick a team, when needed. */
export const requireOrg = cache(async (): Promise<OrgContext> => {
  const { userId, orgId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();
  if (!orgId) redirect("/select-organization");
  return { userId, orgId };
});

/** For actions and route handlers: null when there is no signed-in team member. */
export async function getOrgContext(): Promise<OrgContext | null> {
  const { userId, orgId } = await auth();
  return userId && orgId ? { userId, orgId } : null;
}

/** Whether the signed-in person is an admin of the team they have open. */
export async function isOrgAdmin(): Promise<boolean> {
  return (await auth()).orgRole === "org:admin";
}

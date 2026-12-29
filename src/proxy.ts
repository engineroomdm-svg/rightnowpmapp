import { clerkMiddleware } from "@clerk/nextjs/server";

// Attaches the Clerk session to each request. Access is enforced where data is
// read or changed: requireOrg() in pages, runAction() in actions, and
// getOrgContext() in route handlers.
export default clerkMiddleware({
  // Links in emails name their team, so opening one switches to that team first.
  organizationSyncOptions: { organizationPatterns: ["/go/:id", "/go/:id/(.*)"] },
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
    // Always run for Clerk-specific frontend API routes
    "/__clerk/(.*)",
  ],
};

import { clerkInstrumentHandler } from "@clerk/mcp-tools/next";
import { createMcpHandler } from "mcp-handler";
import { mcpAuthOptions } from "@/server/mcp/auth";
import { instructions, registerTools } from "@/server/mcp/tools";

// The address teammates add to Claude as a custom connector. Clerk checks the
// sign-in token before any request reaches the tools.
const handler = clerkInstrumentHandler(
  createMcpHandler(registerTools, {
    serverInfo: { name: "RightNow Projects", version: "1.0.0" },
    instructions,
  }),
  mcpAuthOptions(),
);

export { handler as GET, handler as POST, handler as DELETE };

import { metadataCorsHandler, protectedResourceMetadataHandler } from "@clerk/mcp-tools/next";
import { mcpAuthOptions } from "@/server/mcp/auth";

/** Tells Claude where to sign people in. Made per request because it needs the Clerk key. */
export function GET(request: Request) {
  return protectedResourceMetadataHandler(mcpAuthOptions())(request);
}

export const OPTIONS = metadataCorsHandler();

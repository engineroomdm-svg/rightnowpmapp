import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { z } from "zod";
import { getOrgContext } from "@/server/auth";
import { AppError, NotFoundError } from "@/server/errors";
import { signUpload } from "@/server/services/attachments";

/** Gives the browser a URL to send one file to. Called by `uploadPresigned`. */
export async function POST(request: Request) {
  const ctx = await getOrgContext();
  if (!ctx) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as HandleUploadPresignedBody | null;
  if (body?.type !== "blob.generate-presigned-url") {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  try {
    const result = await handleUploadPresigned({
      body,
      request,
      // Only checks completion callbacks, which this app doesn't use, but the
      // helper refuses to run without a value.
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY || "unused",
      getSignedToken: async (pathname, id) => {
        if (!z.uuid().safeParse(id).success) throw new NotFoundError("File not found.");
        return { token: await signUpload(ctx, id!, pathname) };
      },
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof AppError) return Response.json({ error: error.message }, { status: 404 });
    console.error("Couldn't sign an upload:", error);
    return Response.json({ error: "The upload couldn't start" }, { status: 500 });
  }
}

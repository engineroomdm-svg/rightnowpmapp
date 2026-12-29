"use server";

import { after } from "next/server";
import { z } from "zod";
import { MAX_FILE_SIZE } from "@/lib/constants";
import * as attachments from "@/server/services/attachments";
import { getTaskDetail } from "@/server/services/tasks";
import { runAction } from "./run";

const startSchema = z.object({
  taskId: z.uuid(),
  name: z
    .string()
    // Control characters would break the download's file name.
    .transform((name) => name.replace(/\p{Cc}/gu, "").trim())
    .pipe(z.string().min(1, "The file needs a name.").max(255, "That file name is too long.")),
  contentType: z.string().max(255).regex(/^[\w.+-]+\/[\w.+-]+$/).catch("application/octet-stream"),
  size: z.number().int().min(1, "That file is empty.").max(MAX_FILE_SIZE, "Files can be up to 100 MB."),
});
const idSchema = z.object({ id: z.uuid() });

export async function startUpload(input: z.input<typeof startSchema>) {
  return runAction(startSchema, input, async (ctx, data) => {
    const upload = await attachments.startUpload(ctx, data);
    after(() => attachments.removeAbandonedUploads(ctx));
    return upload;
  });
}

export async function finishUpload(input: z.input<typeof idSchema>) {
  return runAction(idSchema, input, async (ctx, { id }) =>
    getTaskDetail(ctx, await attachments.finishUpload(ctx, id)),
  );
}

export async function deleteAttachment(input: z.input<typeof idSchema>) {
  return runAction(idSchema, input, async (ctx, { id }) =>
    getTaskDetail(ctx, await attachments.deleteAttachment(ctx, id)),
  );
}

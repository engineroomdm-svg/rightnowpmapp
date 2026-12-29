import "server-only";
import { BlobNotFoundError, del, head, issueSignedToken } from "@vercel/blob";
import { and, eq, inArray, isNull, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { attachments } from "@/db/schema";
import type { OrgContext } from "../auth";
import { AppError, NotFoundError } from "../errors";
import { findTask } from "./tasks";

// An upload has three steps: startUpload() saves a row, the browser sends the
// file straight to Vercel Blob with a URL from signUpload(), and finishUpload()
// marks the row as uploaded. The row comes first so that every stored file has
// one, and an upload that was abandoned halfway can be found and cleaned up.

type AttachmentRow = typeof attachments.$inferSelect;
type FileRef = Pick<AttachmentRow, "id" | "orgId" | "taskId">;

const HOUR = 60 * 60 * 1000;

/** Where the file is stored. It never contains the file's name. */
export const blobPath = (file: FileRef) => `${file.orgId}/${file.taskId}/${file.id}`;

const owned = (ctx: OrgContext, id: string) =>
  and(eq(attachments.id, id), eq(attachments.orgId, ctx.orgId));

async function findRow(ctx: OrgContext, id: string): Promise<AttachmentRow> {
  const [row] = await getDb().select().from(attachments).where(owned(ctx, id));
  if (!row) throw new NotFoundError("File not found.");
  return row;
}

export async function startUpload(
  ctx: OrgContext,
  input: { taskId: string; name: string; contentType: string; size: number },
): Promise<{ id: string; path: string }> {
  // Vercel sets the first of these when a store is connected to the project.
  if (!process.env.BLOB_STORE_ID && !process.env.BLOB_READ_WRITE_TOKEN) {
    throw new AppError("File storage isn't set up yet. Connect a Vercel Blob store to the app first.");
  }
  await findTask(ctx, input.taskId);
  const [row] = await getDb()
    .insert(attachments)
    .values({ ...input, orgId: ctx.orgId, uploadedBy: ctx.userId })
    .returning();
  return { id: row.id, path: blobPath(row) };
}

/** Allows one upload, to this file's own path and no larger than announced. */
export async function signUpload(ctx: OrgContext, id: string, path: string) {
  const row = await findRow(ctx, id);
  if (row.uploadedAt || row.uploadedBy !== ctx.userId || path !== blobPath(row)) {
    throw new NotFoundError("File not found.");
  }
  return issueSignedToken({
    pathname: path,
    operations: ["put"],
    maximumSizeInBytes: row.size,
    validUntil: Date.now() + HOUR,
  });
}

export async function finishUpload(ctx: OrgContext, id: string): Promise<string> {
  const row = await findRow(ctx, id);
  if (row.uploadedAt) return row.taskId;
  const blob = await head(blobPath(row)).catch((error) => {
    if (error instanceof BlobNotFoundError) throw new AppError("The file didn't arrive. Try again.");
    throw error;
  });
  await getDb()
    .update(attachments)
    .set({ size: blob.size, uploadedAt: new Date() })
    .where(owned(ctx, id));
  return row.taskId;
}

export async function getAttachment(ctx: OrgContext, id: string): Promise<AttachmentRow> {
  const row = await findRow(ctx, id);
  if (!row.uploadedAt) throw new NotFoundError("File not found.");
  return row;
}

/** Deletes the file before the row, so a failure can be tried again. */
export async function deleteAttachment(ctx: OrgContext, id: string): Promise<string> {
  const row = await findRow(ctx, id);
  await del(blobPath(row));
  await getDb().delete(attachments).where(owned(ctx, id));
  return row.taskId;
}

export async function listFiles(ctx: OrgContext, taskId: string): Promise<string[]> {
  const rows = await getDb()
    .select()
    .from(attachments)
    .where(and(eq(attachments.taskId, taskId), eq(attachments.orgId, ctx.orgId)));
  return rows.map(blobPath);
}

/** For files whose task is already gone. Never throws. */
export async function removeFiles(paths: string[]) {
  try {
    await del(paths);
  } catch (error) {
    console.error("These files are no longer used but couldn't be deleted:", paths, error);
  }
}

/** Clears the team's uploads that were started over a day ago and never finished. */
export async function removeAbandonedUploads(ctx: OrgContext) {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(attachments)
      .where(
        and(
          eq(attachments.orgId, ctx.orgId),
          isNull(attachments.uploadedAt),
          lt(attachments.createdAt, new Date(Date.now() - 24 * HOUR)),
        ),
      )
      .limit(100);
    if (!rows.length) return;
    await del(rows.map(blobPath));
    await db.delete(attachments).where(
      inArray(
        attachments.id,
        rows.map((row) => row.id),
      ),
    );
  } catch (error) {
    console.error("Abandoned uploads weren't cleaned up:", error);
  }
}

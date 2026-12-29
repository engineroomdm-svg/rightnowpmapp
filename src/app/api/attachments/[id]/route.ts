import { get } from "@vercel/blob";
import { z } from "zod";
import { opensInBrowser } from "@/lib/files";
import { getOrgContext } from "@/server/auth";
import { NotFoundError } from "@/server/errors";
import { blobPath, getAttachment } from "@/server/services/attachments";

const text = (message: string, status: number) => new Response(message, { status });

/** RFC 6266: a plain ASCII name for old browsers, then the real one. */
function disposition(type: "inline" | "attachment", name: string) {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name.toWellFormed()).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Streams a file to a member of its team. Add ?download to always save it. */
export async function GET(request: Request, { params }: RouteContext<"/api/attachments/[id]">) {
  const ctx = await getOrgContext();
  if (!ctx) return text("Sign in to open this file.", 401);
  const { id } = await params;
  try {
    if (!z.uuid().safeParse(id).success) throw new NotFoundError();
    const file = await getAttachment(ctx, id);

    // Compression would make the length wrong. Ranges let videos skip ahead.
    const forwarded = new Headers({ "accept-encoding": "identity" });
    for (const name of ["range", "if-range"]) {
      const value = request.headers.get(name);
      if (value) forwarded.set(name, value);
    }
    const result = await get(blobPath(file), {
      access: "private",
      ifNoneMatch: request.headers.get("if-none-match") ?? undefined,
      headers: forwarded,
      abortSignal: request.signal,
    });
    if (!result) throw new NotFoundError();

    const headers = new Headers({
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
      ETag: result.blob.etag,
    });
    if (result.statusCode === 304) return new Response(null, { status: 304, headers });

    // Anything that could run scripts on the app's own address, such as HTML
    // or SVG, is only ever downloaded.
    const inline = opensInBrowser(file.contentType) && !new URL(request.url).searchParams.has("download");
    headers.set("Content-Type", file.contentType);
    headers.set("Content-Disposition", disposition(inline ? "inline" : "attachment", file.name));
    for (const name of ["accept-ranges", "content-range", "content-length"]) {
      const value = result.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(result.stream, { status: headers.has("content-range") ? 206 : 200, headers });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return text("This file doesn't exist, or it belongs to another team.", 404);
    }
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("Couldn't open a file:", error);
    return text("The file couldn't be opened. Try again in a moment.", 502);
  }
}

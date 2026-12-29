"use client";

import { uploadPresigned } from "@vercel/blob/client";
import {
  DownloadIcon,
  FileIcon,
  FileTextIcon,
  FilmIcon,
  ImageIcon,
  MusicIcon,
  PaperclipIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { deleteAttachment, finishUpload, startUpload } from "@/actions/attachments";
import { MAX_FILE_SIZE } from "@/lib/constants";
import { timeAgo } from "@/lib/dates";
import { taskKey } from "@/lib/fetcher";
import { formatSize } from "@/lib/files";
import type { AttachmentItem, Member, TaskDetail } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { Save } from "./task-drawer";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

type Upload = { key: string; name: string; percent: number; cancel: () => void };

function TypeIcon({ contentType }: { contentType: string }) {
  const Icon = contentType.startsWith("image/")
    ? ImageIcon
    : contentType.startsWith("video/")
      ? FilmIcon
      : contentType.startsWith("audio/")
        ? MusicIcon
        : contentType.startsWith("text/") || contentType === "application/pdf"
          ? FileTextIcon
          : FileIcon;
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
}

export function TaskAttachments({
  taskId,
  detail,
  members,
  save,
}: {
  taskId: string;
  detail: TaskDetail;
  members: Member[];
  save: Save;
}) {
  const { mutate } = useSWRConfig();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState<AttachmentItem | null>(null);
  const [confirming, setConfirming] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  /** Keeps going if the drawer closes, so it saves to this task by its key. */
  const send = async (file: File) => {
    if (file.size > MAX_FILE_SIZE) {
      toast.error(`${file.name} is too large. Files can be up to ${formatSize(MAX_FILE_SIZE)}.`);
      return;
    }
    const key = crypto.randomUUID();
    const abort = new AbortController();
    setUploads((list) => [...list, { key, name: file.name, percent: 0, cancel: () => abort.abort() }]);
    // One listener per upload, so the warning stays until the last one ends.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    try {
      const contentType = file.type || "application/octet-stream";
      const started = await startUpload({ taskId, name: file.name, contentType, size: file.size });
      if (!started.ok) {
        toast.error(`${file.name}: ${started.error}`);
        return;
      }
      if (abort.signal.aborted) return;
      await uploadPresigned(started.data.path, file, {
        access: "private",
        contentType,
        handleUploadUrl: "/api/attachments/upload",
        clientPayload: started.data.id,
        abortSignal: abort.signal,
        onUploadProgress: ({ percentage }) =>
          setUploads((list) =>
            list.map((u) => (u.key === key ? { ...u, percent: Math.round(percentage) } : u)),
          ),
      });
      const finished = await finishUpload({ id: started.data.id });
      if (finished.ok) await mutate(taskKey(taskId), finished.data, { revalidate: false });
      else toast.error(`${file.name}: ${finished.error}`);
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error("Upload failed:", error);
      toast.error(`${file.name} wasn't uploaded. Check your connection and try again.`);
    } finally {
      window.removeEventListener("beforeunload", warn);
      setUploads((list) => list.filter((u) => u.key !== key));
    }
  };

  const sendAll = (files: FileList | null) => {
    for (const file of files ?? []) void send(file);
  };

  return (
    <section
      aria-labelledby="files-heading"
      className={cn("-mx-3 rounded-lg px-3 py-2", dragging && "bg-accent ring-2 ring-ring")}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(false);
        sendAll(event.dataTransfer.files);
      }}
    >
      <h3 id="files-heading" className="mb-2 text-sm font-medium">Files</h3>
      <ul>
        {detail.attachments.map((file) => {
          const uploader = members.find((m) => m.id === file.uploadedBy);
          const url = `/api/attachments/${file.id}`;
          return (
            <li key={file.id} className="flex items-center gap-2.5 py-1.5 text-sm">
              <TypeIcon contentType={file.contentType} />
              <div className="min-w-0 flex-1">
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  title={file.name}
                  className="block truncate rounded-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {file.name}
                </a>
                <p className="truncate text-xs text-muted-foreground">
                  {formatSize(file.size)}, {uploader?.name ?? "Former member"},{" "}
                  <time dateTime={file.uploadedAt}>{timeAgo(file.uploadedAt)}</time>
                </p>
              </div>
              <Button asChild variant="ghost" size="icon-sm">
                <a href={`${url}?download`} download aria-label={`Download ${file.name}`}>
                  <DownloadIcon />
                </a>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${file.name}`}
                onClick={() => {
                  setDeleting(file);
                  setConfirming(true);
                }}
              >
                <XIcon />
              </Button>
            </li>
          );
        })}
        {uploads.map((upload) => (
          <li key={upload.key} className="flex items-center gap-2.5 py-1.5 text-sm">
            <PaperclipIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate">{upload.name}</p>
              <div
                role="progressbar"
                aria-label={`Uploading ${upload.name}`}
                aria-valuenow={upload.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${upload.percent}%` }}
                />
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Cancel uploading ${upload.name}`}
              onClick={upload.cancel}
            >
              <XIcon />
            </Button>
          </li>
        ))}
      </ul>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Choose files"
        onChange={(event) => {
          sendAll(event.target.files);
          // Lets the same file be chosen again.
          event.target.value = "";
        }}
      />
      <Button variant="outline" size="sm" className="mt-1" onClick={() => input.current?.click()}>
        <PaperclipIcon /> Attach files
      </Button>
      <span className="ml-3 text-xs text-muted-foreground max-sm:hidden">
        or drop them here, up to {formatSize(MAX_FILE_SIZE)} each
      </span>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this file?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              &ldquo;{deleting?.name}&rdquo; will be deleted for the whole team. This can&apos;t be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (!deleting) return;
                const { id } = deleting;
                void save(
                  () => deleteAttachment({ id }),
                  (current) => ({
                    ...current,
                    attachments: current.attachments.filter((f) => f.id !== id),
                  }),
                );
              }}
            >
              Delete file
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

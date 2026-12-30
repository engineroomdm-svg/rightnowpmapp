"use client";

import { ChevronDownIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { addComment, addSubtask, deleteComment, deleteSubtask, updateSubtask } from "@/actions/tasks";
import { PRIORITIES, STATUSES, type Priority, type Status } from "@/lib/constants";
import { timeAgo } from "@/lib/dates";
import { fetcher, FetchError, taskKey } from "@/lib/fetcher";
import type { ActionResult, CommentItem, Member, TaskDetail, TaskItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AssigneeAvatars, assigneeLabel, assigneeNames } from "./assignees";
import { MemberAvatar } from "./member-avatar";
import { QuickAdd } from "./quick-add";
import { TaskAttachments } from "./task-attachments";
import { PriorityLabel, StatusLabel } from "./task-fields";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";

export type TaskPatch = Partial<
  Pick<TaskItem, "title" | "description" | "status" | "priority" | "dueDate">
>;

type Props = {
  taskId: string | null;
  /** The row from the project's list, available before the details load. */
  listTask: TaskItem | undefined;
  members: Member[];
  onClose: () => void;
  onUpdate: (taskId: string, patch: TaskPatch) => void;
  onAssign: (taskId: string, userId: string, assigned: boolean) => void;
  onDelete: (taskId: string) => void;
};

export function TaskDrawer({
  taskId,
  listTask,
  members,
  onClose,
  onUpdate,
  onAssign,
  onDelete,
}: Props) {
  const { data, error, mutate } = useSWR<TaskDetail>(taskId && taskKey(taskId), fetcher, {
    refreshInterval: 30_000,
    shouldRetryOnError: (err) => !(err instanceof FetchError && err.status === 404),
  });
  const missing = error instanceof FetchError && error.status === 404;
  const task = listTask ?? data?.task;

  useEffect(() => {
    if (!taskId || !missing) return;
    toast.error("That task no longer exists.");
    onClose();
    // onClose only edits the URL, so it's safe to leave out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, missing]);

  /**
   * Runs an action that returns the fresh task, showing `optimistic` meanwhile.
   * Actions run one at a time, so whichever result arrives last is the newest.
   */
  const save: Save = async (action, optimistic) => {
    if (optimistic && data) void mutate(optimistic(data), { revalidate: false });
    const result = await action().catch(() => null);
    if (result?.ok) {
      await mutate(result.data, { revalidate: false });
      return true;
    }
    toast.error(result?.error ?? "Your change wasn't saved. Check your connection and try again.");
    if (optimistic) void mutate();
    return false;
  };

  return (
    <Sheet open={Boolean(taskId) && !missing} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        showCloseButton={false}
        className="w-full gap-0 sm:max-w-xl"
        // Focusing the title would select text the reader didn't ask to edit.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <SheetTitle className="sr-only">{task?.title ?? "Task"}</SheetTitle>
        <SheetDescription className="sr-only">Task details, subtasks, files and comments</SheetDescription>
        <div className="flex h-14 shrink-0 items-center justify-end gap-1 border-b px-4">
          {task && <DeleteButton title={task.title} onDelete={() => onDelete(task.id)} />}
          <SheetClose asChild>
            <Button variant="ghost" size="icon" aria-label="Close task">
              <XIcon />
            </Button>
          </SheetClose>
        </div>

        {!task ? (
          <div className="space-y-4 p-6">
            {error ? (
              <p className="text-sm text-muted-foreground">
                This task didn&apos;t load. Check your connection; it will retry on its own.
              </p>
            ) : (
              <>
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-32 w-full" />
              </>
            )}
          </div>
        ) : (
          <div key={task.id} className="min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-5">
            <TaskFields
              task={task}
              members={members}
              onUpdate={(patch) => onUpdate(task.id, patch)}
              onAssign={(userId, assigned) => onAssign(task.id, userId, assigned)}
            />
            {data ? (
              <>
                <Subtasks taskId={task.id} detail={data} save={save} />
                <TaskAttachments taskId={task.id} detail={data} members={members} save={save} />
                <Comments taskId={task.id} detail={data} members={members} save={save} />
              </>
            ) : error ? (
              <p className="text-sm text-muted-foreground">
                Subtasks, files and comments didn&apos;t load. Check your connection; they will retry
                on their own.
              </p>
            ) : (
              <Skeleton className="h-32 w-full" />
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function DeleteButton({ title, onDelete }: { title: string; onDelete: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Delete task">
          <Trash2Icon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this task?</AlertDialogTitle>
          <AlertDialogDescription>
            &ldquo;{title}&rdquo; and its subtasks, files and comments will be deleted for the whole
            team. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onDelete}>
            Delete task
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Text that saves when you leave the field, or when the drawer closes with the
 * cursor still in it. Follows changes from teammates unless you're editing.
 */
function useAutosave(saved: string, onSave: (value: string) => void, required = false) {
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef({ draft, saved, onSave });
  useEffect(() => {
    latest.current = { draft, saved, onSave };
  });

  const commit = () => {
    const { draft: value, saved: before, onSave: send } = latest.current;
    latest.current.draft = null;
    if (value === null) return;
    const next = value.trim();
    if (next !== before && (next || !required)) send(next);
  };
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  useEffect(() => () => commitRef.current(), []);

  return {
    value: draft ?? saved,
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value),
    onBlur: () => {
      commit();
      setDraft(null);
    },
  };
}

function TaskFields({
  task,
  members,
  onUpdate,
  onAssign,
}: {
  task: TaskItem;
  members: Member[];
  onUpdate: (patch: TaskPatch) => void;
  onAssign: (userId: string, assigned: boolean) => void;
}) {
  const title = useAutosave(task.title, (value) => onUpdate({ title: value }), true);
  const description = useAutosave(task.description, (value) => onUpdate({ description: value }));

  return (
    <div>
      <Textarea
        aria-label="Title"
        rows={1}
        maxLength={200}
        {...title}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        className="-mx-2 min-h-0 w-[calc(100%+1rem)] resize-none border-transparent px-2 py-1 text-xl font-semibold shadow-none hover:border-input md:text-xl"
      />

      <div className="mt-5 grid grid-cols-[6rem_1fr] items-center gap-y-2.5 text-sm">
        <Label htmlFor="task-status" className="font-normal text-muted-foreground">Status</Label>
        <Select value={task.status} onValueChange={(status: Status) => onUpdate({ status })}>
          <SelectTrigger id="task-status" className="w-full max-w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                <StatusLabel status={status} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Label htmlFor="task-assignees" className="font-normal text-muted-foreground">Assignees</Label>
        <AssigneePicker ids={task.assigneeIds} members={members} onAssign={onAssign} />

        <Label htmlFor="task-priority" className="font-normal text-muted-foreground">Priority</Label>
        <Select value={task.priority} onValueChange={(priority: Priority) => onUpdate({ priority })}>
          <SelectTrigger id="task-priority" className="w-full max-w-60">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRIORITIES.map((priority) => (
              <SelectItem key={priority} value={priority}>
                <PriorityLabel priority={priority} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Label htmlFor="task-due" className="font-normal text-muted-foreground">Due date</Label>
        <DueDateInput value={task.dueDate} onSave={(dueDate) => onUpdate({ dueDate })} />
      </div>

      <Label htmlFor="task-description" className="mt-6 mb-2">Description</Label>
      <Textarea
        id="task-description"
        rows={4}
        maxLength={10_000}
        placeholder="Add details, links or steps"
        {...description}
      />
    </div>
  );
}

/** Stays open while you tick people, and saves each one right away. */
function AssigneePicker({
  ids,
  members,
  onAssign,
}: {
  ids: string[];
  members: Member[];
  onAssign: (userId: string, assigned: boolean) => void;
}) {
  // People who left the team can be taken off, but not put back.
  const former = ids.filter((id) => !members.some((m) => m.id === id));
  const names = assigneeNames(ids, members);
  const people = [
    ...members.map((member) => ({ id: member.id, name: member.name, member })),
    ...former.map((id) => ({ id, name: "Former member", member: undefined })),
  ];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          id="task-assignees"
          variant="outline"
          aria-label={`Assignees: ${names || "No one"}`}
          className="w-full max-w-60 justify-start px-2.5 font-normal"
        >
          {ids.length > 0 && <AssigneeAvatars ids={ids} members={members} />}
          <span className="min-w-0 flex-1 truncate text-left" title={names}>
            {assigneeLabel(ids, members) || "No one"}
          </span>
          <ChevronDownIcon className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 w-60">
        {people.map(({ id, name, member }) => (
          <DropdownMenuCheckboxItem
            key={id}
            checked={ids.includes(id)}
            onCheckedChange={(checked) => onAssign(id, checked)}
            onSelect={(event) => event.preventDefault()}
          >
            <MemberAvatar member={member} /> <span className="truncate">{name}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Saves once a full date is picked or typed, not while the year is half typed. */
function DueDateInput({
  value,
  onSave,
}: {
  value: string | null;
  onSave: (date: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (next: string) => {
    if ((next || null) !== value && (!next || next >= "1900-01-01")) onSave(next || null);
  };
  return (
    <div className="flex max-w-60 items-center gap-1">
      <Input
        id="task-due"
        type="date"
        max="9999-12-31"
        value={draft ?? value ?? ""}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => {
          if (draft !== null && event.target.validity.valid) commit(draft);
          setDraft(null);
        }}
      />
      {value && (
        <Button variant="ghost" size="icon-sm" aria-label="Clear due date" onClick={() => onSave(null)}>
          <XIcon />
        </Button>
      )}
    </div>
  );
}

export type Save = (
  action: () => Promise<ActionResult<TaskDetail>>,
  optimistic?: (detail: TaskDetail) => TaskDetail,
) => Promise<boolean>;

function Subtasks({ taskId, detail, save }: { taskId: string; detail: TaskDetail; save: Save }) {
  const { subtasks } = detail;
  const done = subtasks.filter((subtask) => subtask.completed).length;
  return (
    <section aria-labelledby="subtasks-heading">
      <h3 id="subtasks-heading" className="mb-2 text-sm font-medium">
        Subtasks
        {subtasks.length > 0 && (
          <span className="ml-2 font-normal text-muted-foreground tabular-nums">
            {done} of {subtasks.length} done
          </span>
        )}
      </h3>
      <ul>
        {subtasks.map((subtask) => (
          <li key={subtask.id} className="group flex items-start gap-2.5 py-1.5 text-sm">
            <Checkbox
              id={subtask.id}
              className="mt-0.5"
              checked={subtask.completed}
              onCheckedChange={(checked) => {
                const completed = checked === true;
                void save(
                  () => updateSubtask({ subtaskId: subtask.id, completed }),
                  (current) => ({
                    ...current,
                    subtasks: current.subtasks.map((s) =>
                      s.id === subtask.id ? { ...s, completed } : s,
                    ),
                  }),
                );
              }}
            />
            <label
              htmlFor={subtask.id}
              className={cn(
                "min-w-0 flex-1 cursor-pointer break-words",
                subtask.completed && "text-muted-foreground line-through",
              )}
            >
              {subtask.title}
            </label>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Delete subtask ${subtask.title}`}
              className="md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              onClick={() =>
                save(
                  () => deleteSubtask({ subtaskId: subtask.id }),
                  (current) => ({
                    ...current,
                    subtasks: current.subtasks.filter((s) => s.id !== subtask.id),
                  }),
                )
              }
            >
              <XIcon />
            </Button>
          </li>
        ))}
      </ul>
      <div className="-ml-2.5">
        <QuickAdd label="Add subtask" onAdd={(title) => save(() => addSubtask({ taskId, title }))} />
      </div>
    </section>
  );
}

function Comments({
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
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState<CommentItem | null>(null);
  const [confirming, setConfirming] = useState(false);

  const submit = async () => {
    if (!body.trim() || sending) return;
    setSending(true);
    if (await save(() => addComment({ taskId, body }))) setBody("");
    setSending(false);
  };

  return (
    <section aria-labelledby="comments-heading">
      <h3 id="comments-heading" className="mb-3 text-sm font-medium">Comments</h3>
      <ul className="space-y-4">
        {detail.comments.map((comment) => {
          const author = members.find((m) => m.id === comment.authorId);
          return (
            <li key={comment.id} className="flex gap-3 text-sm">
              <MemberAvatar member={author} />
              <div className="min-w-0 flex-1">
                <p>
                  <span className="font-medium">{author?.name ?? "Former member"}</span>{" "}
                  <time dateTime={comment.createdAt} className="text-xs text-muted-foreground">
                    {timeAgo(comment.createdAt)}
                  </time>
                </p>
                <p className="mt-0.5 break-words whitespace-pre-wrap">{comment.body}</p>
              </div>
              {comment.canDelete && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="-mt-1 text-muted-foreground"
                  aria-label={`Delete comment by ${author?.name ?? "Former member"}`}
                  onClick={() => {
                    setDeleting(comment);
                    setConfirming(true);
                  }}
                >
                  <Trash2Icon />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Textarea
          aria-label="Write a comment"
          placeholder="Write a comment"
          rows={2}
          maxLength={5000}
          value={body}
          readOnly={sending}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit();
          }}
        />
        <Button type="submit" size="sm" className="mt-2" disabled={sending || !body.trim()}>
          Comment
        </Button>
      </form>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
            <AlertDialogDescription>
              It will be deleted for the whole team. This can&apos;t be undone.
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
                  () => deleteComment({ commentId: id }),
                  (current) => ({
                    ...current,
                    comments: current.comments.filter((c) => c.id !== id),
                  }),
                );
              }}
            >
              Delete comment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

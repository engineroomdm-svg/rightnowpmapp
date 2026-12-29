import type { Member } from "@/lib/types";
import { MemberAvatar } from "./member-avatar";

const MAX_AVATARS = 3;

export const assigneeNames = (ids: string[], members: Member[]) =>
  ids.map((id) => members.find((m) => m.id === id)?.name ?? "Former member").join(", ");

/** Full name for one person, first names for several, which have to fit in the same space. */
export function assigneeLabel(ids: string[], members: Member[]) {
  if (ids.length < 2) return assigneeNames(ids, members);
  return ids
    .map((id) => members.find((m) => m.id === id)?.name.trim().split(/\s+/)[0] ?? "Former member")
    .join(", ");
}

/** Pictures of the people on a task. Decorative, like MemberAvatar. */
export function AssigneeAvatars({ ids, members }: { ids: string[]; members: Member[] }) {
  // A "+1" would take as much room as the picture it hides.
  const shown = ids.length > MAX_AVATARS + 1 ? ids.slice(0, MAX_AVATARS) : ids;
  const hidden = ids.slice(shown.length);
  return (
    <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
      {shown.map((id) => (
        <MemberAvatar key={id} member={members.find((m) => m.id === id)} />
      ))}
      {hidden.length > 0 && (
        <span className="text-xs text-muted-foreground" title={assigneeNames(hidden, members)}>
          +{hidden.length}
        </span>
      )}
    </span>
  );
}

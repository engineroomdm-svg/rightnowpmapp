import type { Member } from "@/lib/types";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

/** Decorative: always show or announce the name next to it. */
export function MemberAvatar({ member }: { member: Member | undefined }) {
  const name = member?.name ?? "Former member";
  return (
    <Avatar size="sm" aria-hidden title={name}>
      {member?.imageUrl && <AvatarImage src={member.imageUrl} alt="" />}
      <AvatarFallback className="bg-secondary font-medium text-secondary-foreground">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Input } from "./ui/input";

/** One-line form that stays open so several tasks can be added in a row. */
export function QuickAdd({
  label,
  onAdd,
}: {
  label: string;
  onAdd: (title: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="relative"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!title.trim() || busy) return;
        setBusy(true);
        if (await onAdd(title)) setTitle("");
        setBusy(false);
      }}
    >
      <PlusIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label={label}
        placeholder={label}
        maxLength={200}
        value={title}
        readOnly={busy}
        onChange={(event) => setTitle(event.target.value)}
        className="border-transparent bg-transparent pl-8 shadow-none hover:bg-accent/60 focus-visible:bg-background"
      />
    </form>
  );
}

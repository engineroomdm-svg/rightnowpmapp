"use client";

import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useId, useState } from "react";
import { STATUS_LABELS, STATUSES, type Status } from "@/lib/constants";
import type { Member, TaskItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MemberAvatar } from "./member-avatar";
import { QuickAdd } from "./quick-add";
import { DueDate, PriorityLabel, StatusLabel } from "./task-fields";
import { TaskCounts } from "./task-list";

const isStatus = (id: unknown): id is Status => STATUSES.includes(id as Status);

/** Left and right arrows jump to the next column; up and down move within one. */
const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const step = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0;
  if (!step) return sortableKeyboardCoordinates(event, args);
  event.preventDefault();
  const { over, active, droppableRects } = args.context;
  const container = (over ?? active)?.data.current?.sortable?.containerId ?? over?.id;
  const target = STATUSES[STATUSES.indexOf(container) + step];
  const rect = target && droppableRects.get(target);
  return rect ? { x: rect.left + 8, y: rect.top + 4 } : undefined;
};

type BoardProps = {
  /** In board order. */
  tasks: TaskItem[];
  members: Member[];
  onOpen: (taskId: string) => void;
  onMove: (taskId: string, status: Status, afterTaskId: string | null) => void;
  onAdd: (title: string, status: Status) => Promise<boolean>;
};

export function TaskBoard({ tasks, members, onOpen, onMove, onAdd }: BoardProps) {
  const dndId = useId();
  // A private copy while dragging, so a background refresh can't disturb the drag.
  const [draft, setDraft] = useState<TaskItem[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const items = draft ?? tasks;
  const activeTask = items.find((task) => task.id === activeId);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );

  const reset = () => {
    setDraft(null);
    setActiveId(null);
  };

  /** Shows the card in the column it is over before it's dropped. */
  const handleDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    setDraft((current) => {
      const list = current ?? tasks;
      const from = list.findIndex((task) => task.id === active.id);
      const overTask = list.find((task) => task.id === over.id);
      const status = isStatus(over.id) ? over.id : overTask?.status;
      if (from === -1 || !status || list[from].status === status) return current;
      const next = list.filter((task) => task.id !== active.id);
      const to = overTask ? next.indexOf(overTask) : next.length;
      next.splice(to, 0, { ...list[from], status });
      return next;
    });
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const original = tasks.find((task) => task.id === active.id);
    const from = items.findIndex((task) => task.id === active.id);
    reset();
    if (!over || !original || from === -1) return;

    const status = items[from].status;
    const to = items.findIndex((task) => task.id === over.id);
    const final = to === -1 ? items : arrayMove(items, from, to);
    const above = (list: TaskItem[], inStatus: Status) => {
      const column = list.filter((task) => task.status === inStatus);
      return column[column.findIndex((task) => task.id === active.id) - 1]?.id ?? null;
    };
    const afterTaskId = above(final, status);
    if (status === original.status && afterTaskId === above(tasks, status)) return;
    onMove(original.id, status, afterTaskId);
  };

  const titleOf = (id: unknown) => tasks.find((task) => task.id === id)?.title ?? "Task";
  const placeOf = (id: unknown) =>
    isStatus(id) ? STATUS_LABELS[id] : `the position of ${titleOf(id)}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over && over.id !== active.id ? `${titleOf(active.id)} is over ${placeOf(over.id)}.` : undefined,
    onDragEnd: ({ active }) => {
      const status = items.find((task) => task.id === active.id)?.status;
      return `Dropped ${titleOf(active.id)}${status ? ` in ${STATUS_LABELS[status]}` : ""}.`;
    },
    onDragCancel: ({ active }) => `Move cancelled. ${titleOf(active.id)} is back where it was.`,
  };

  return (
    <DndContext
      id={dndId}
      accessibility={{ announcements }}
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={({ active }) => {
        setActiveId(String(active.id));
        setDraft(tasks);
      }}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={reset}
    >
      <div className="flex h-full snap-x gap-4 overflow-x-auto px-4 pb-4 sm:px-8">
        {STATUSES.map((status) => (
          <BoardColumn
            key={status}
            status={status}
            tasks={items.filter((task) => task.status === status)}
            members={members}
            onOpen={onOpen}
            onAdd={(title) => onAdd(title, status)}
          />
        ))}
      </div>
      <DragOverlay>
        {activeTask && (
          <CardBody task={activeTask} members={members} className="rotate-1 shadow-lg" />
        )}
      </DragOverlay>
    </DndContext>
  );
}

function BoardColumn({
  status,
  tasks,
  members,
  onOpen,
  onAdd,
}: {
  status: Status;
  tasks: TaskItem[];
  members: Member[];
  onOpen: (taskId: string) => void;
  onAdd: (title: string) => Promise<boolean>;
}) {
  const { setNodeRef } = useDroppable({ id: status });
  return (
    <section
      data-status={status}
      className="flex max-h-full w-72 shrink-0 snap-start flex-col self-start rounded-lg bg-muted sm:min-w-60 sm:flex-1"
    >
      <h2 className="flex items-center justify-between px-3 pt-3 pb-2 text-sm font-medium">
        <StatusLabel status={status} />
        <span className="font-normal text-muted-foreground tabular-nums">{tasks.length}</span>
      </h2>
      <SortableContext id={status} items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-16 flex-col gap-2 overflow-y-auto px-2 py-1">
          {tasks.map((task) => (
            <SortableCard key={task.id} task={task} members={members} onOpen={onOpen} />
          ))}
        </ul>
      </SortableContext>
      <div className="p-2">
        <QuickAdd label="Add task" onAdd={onAdd} />
      </div>
    </section>
  );
}

function SortableCard({
  task,
  members,
  onOpen,
}: {
  task: TaskItem;
  members: Member[];
  onOpen: (taskId: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    attributes: { role: "group", roleDescription: "draggable task" },
  });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <div
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={task.title}
        onClick={() => onOpen(task.id)}
        className={cn(
          "cursor-pointer touch-manipulation rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isDragging && "opacity-40",
        )}
      >
        <CardBody task={task} members={members} onOpen={onOpen} />
      </div>
    </li>
  );
}

function CardBody({
  task,
  members,
  onOpen,
  className,
}: {
  task: TaskItem;
  members: Member[];
  onOpen?: (taskId: string) => void;
  className?: string;
}) {
  const assignee = members.find((m) => m.id === task.assigneeId);
  return (
    <div className={cn("rounded-md border bg-card p-3 text-sm hover:border-ring/60", className)}>
      <button
        type="button"
        className="rounded-sm text-left font-medium break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(event) => {
          event.stopPropagation();
          onOpen?.(task.id);
        }}
      >
        {task.title}
      </button>
      <div className="mt-2.5 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <PriorityLabel priority={task.priority} />
        {task.dueDate && <DueDate date={task.dueDate} status={task.status} />}
        <TaskCounts task={task} />
        {task.assigneeId && (
          <span className="ml-auto">
            <MemberAvatar member={assignee} />
            <span className="sr-only">Assigned to {assignee?.name ?? "a former member"}</span>
          </span>
        )}
      </div>
    </div>
  );
}

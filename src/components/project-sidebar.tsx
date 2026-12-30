"use client";

import { OrganizationSwitcher, useAuth } from "@clerk/nextjs";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronRightIcon,
  EllipsisIcon,
  LayoutListIcon,
  ListTodoIcon,
  MailIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setProjectArchived } from "@/actions/projects";
import { PROJECT_COLOR_CLASSES } from "@/lib/constants";
import type { ProjectItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PendingInvites } from "./pending-invites";
import { ProjectDialog } from "./project-dialog";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

const rowClass =
  "flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring";

export function ProjectSidebar({
  projects,
  onNavigate,
}: {
  projects: ProjectItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { orgRole } = useAuth();
  const [dialog, setDialog] = useState<{ project?: ProjectItem } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const active = projects.filter((project) => !project.archivedAt);
  const archived = projects.filter((project) => project.archivedAt);

  const row = (project: ProjectItem) => (
    <ProjectRow
      key={project.id}
      project={project}
      current={pathname === `/projects/${project.id}`}
      onEdit={() => setDialog({ project })}
      onNavigate={onNavigate}
    />
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center border-b px-3">
        <OrganizationSwitcher
          hidePersonal
          afterSelectOrganizationUrl="/"
          afterCreateOrganizationUrl="/"
          afterLeaveOrganizationUrl="/select-organization"
        >
          {orgRole === "org:admin" && (
            <OrganizationSwitcher.OrganizationProfilePage
              label="Pending invites"
              url="pending-invites"
              labelIcon={<MailIcon className="size-4" />}
            >
              <PendingInvites />
            </OrganizationSwitcher.OrganizationProfilePage>
          )}
        </OrganizationSwitcher>
      </div>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3">
        <Link
          href="/"
          onClick={onNavigate}
          aria-current={pathname === "/" ? "page" : undefined}
          className={cn(rowClass, "flex-none", pathname === "/" && "bg-sidebar-accent font-medium")}
        >
          <ListTodoIcon className="size-4 text-muted-foreground" /> My Tasks
        </Link>
        <Link
          href="/projects"
          onClick={onNavigate}
          aria-current={pathname === "/projects" ? "page" : undefined}
          className={cn(
            rowClass,
            "flex-none",
            pathname === "/projects" && "bg-sidebar-accent font-medium",
          )}
        >
          <LayoutListIcon className="size-4 text-muted-foreground" /> All projects
        </Link>

        <Link
          href="/team"
          onClick={onNavigate}
          aria-current={pathname === "/team" ? "page" : undefined}
          className={cn(rowClass, "flex-none", pathname === "/team" && "bg-sidebar-accent font-medium")}
        >
          <UsersIcon className="size-4 text-muted-foreground" /> Team
        </Link>

        <div className="mt-5 mb-1 flex items-center justify-between pl-2">
          <h2 className="text-sm font-medium text-muted-foreground">Projects</h2>
          <Button variant="ghost" size="icon-xs" aria-label="New project" onClick={() => setDialog({})}>
            <PlusIcon className="size-4" />
          </Button>
        </div>
        {active.length ? (
          active.map(row)
        ) : (
          <p className="px-2 py-1 text-sm text-muted-foreground">No projects yet</p>
        )}

        {archived.length > 0 && (
          <div className="mt-5">
            <button
              type="button"
              aria-expanded={showArchived}
              onClick={() => setShowArchived((open) => !open)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRightIcon
                className={cn("size-4 transition-transform", showArchived && "rotate-90")}
              />
              Archived ({archived.length})
            </button>
            {showArchived && archived.map(row)}
          </div>
        )}
      </nav>
      <div className="flex border-t p-3">
        <Link
          href="/settings"
          onClick={onNavigate}
          aria-current={pathname === "/settings" ? "page" : undefined}
          className={cn(rowClass, pathname === "/settings" && "bg-sidebar-accent font-medium")}
        >
          <SettingsIcon className="size-4 text-muted-foreground" /> Settings
        </Link>
      </div>
      {dialog && <ProjectDialog project={dialog.project} onClose={() => setDialog(null)} />}
    </div>
  );
}

function ProjectRow({
  project,
  current,
  onEdit,
  onNavigate,
}: {
  project: ProjectItem;
  current: boolean;
  onEdit: () => void;
  onNavigate?: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const archive = (archived: boolean) =>
    startTransition(async () => {
      const result = await setProjectArchived({ projectId: project.id, archived });
      if (result.ok) toast.success(archived ? "Project archived" : "Project restored");
      else toast.error(result.error);
    });

  return (
    <div className={cn("group relative flex items-center", pending && "opacity-50")}>
      <Link
        href={`/projects/${project.id}`}
        onClick={onNavigate}
        aria-current={current ? "page" : undefined}
        className={cn(rowClass, "pr-9", current && "bg-sidebar-accent font-medium")}
      >
        <span className={cn("size-2.5 shrink-0 rounded-sm", PROJECT_COLOR_CLASSES[project.color])} />
        <span className="truncate">{project.name}</span>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Options for ${project.name}`}
            className="absolute right-1.5 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100 md:data-[state=open]:opacity-100"
          >
            <EllipsisIcon className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onEdit}>
            <PencilIcon /> Edit
          </DropdownMenuItem>
          {project.archivedAt ? (
            <DropdownMenuItem onSelect={() => archive(false)}>
              <ArchiveRestoreIcon /> Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => archive(true)}>
              <ArchiveIcon /> Archive
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

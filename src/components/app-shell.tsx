"use client";

import { UserButton } from "@clerk/nextjs";
import { MenuIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ProjectItem } from "@/lib/types";
import { NotificationBell } from "./notification-bell";
import { ProjectSidebar } from "./project-sidebar";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "./ui/sheet";

const REFRESH_MS = 45_000;

/** Picks up teammates' changes while the tab is visible, and on return to it. */
function useLiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && router.refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
}

export function AppShell({
  orgId,
  projects,
  children,
}: {
  orgId: string;
  projects: ProjectItem[];
  children: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  useLiveRefresh();

  return (
    <div className="flex h-dvh">
      <aside className="hidden w-64 shrink-0 border-r bg-sidebar text-sidebar-foreground md:block">
        <ProjectSidebar projects={projects} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="-ml-2 md:hidden" aria-label="Open menu">
                <MenuIcon />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 bg-sidebar p-0" showCloseButton={false}>
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <SheetDescription className="sr-only">Teams, projects and settings</SheetDescription>
              <ProjectSidebar projects={projects} onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
          <div className="ml-auto flex items-center gap-3">
            <NotificationBell orgId={orgId} />
            <UserButton />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

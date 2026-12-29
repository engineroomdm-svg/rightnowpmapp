import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-lg font-semibold">Project not found</h1>
      <p className="mt-2 mb-5 text-sm text-muted-foreground">
        It may belong to another team. Use the menu at the top of the sidebar to switch teams.
      </p>
      <Button asChild variant="outline">
        <Link href="/projects">See all projects</Link>
      </Button>
    </div>
  );
}

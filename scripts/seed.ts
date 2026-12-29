/**
 * Adds two sample projects to one of your Clerk organizations.
 *
 *   npm run db:seed                    uses your only organization
 *   npm run db:seed -- --org org_123   picks one
 *   npm run db:seed -- --force         adds samples even if the team has projects
 *
 * It only ever adds rows, and it sends no notifications or emails.
 */
import { parseArgs } from "node:util";
import { createClerkClient } from "@clerk/backend";
import { config } from "dotenv";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import type { Priority, ProjectColor, Status } from "../src/lib/constants";

config({ path: [".env.local", ".env"], quiet: true });

type SampleTask = {
  title: string;
  description?: string;
  status: Status;
  priority: Priority;
  /** Days from today. */
  due?: number;
  subtasks?: [title: string, completed: boolean][];
  comments?: string[];
};
type SampleProject = {
  name: string;
  description: string;
  color: ProjectColor;
  tasks: SampleTask[];
};

const SAMPLES: SampleProject[] = [
  {
    name: "Website refresh",
    description: "New homepage, faster pages and a simpler contact form.",
    color: "teal",
    tasks: [
      {
        title: "Collect feedback on the current homepage",
        status: "done",
        priority: "medium",
        due: -6,
        comments: ["Notes from all five calls are in the shared folder."],
      },
      {
        title: "Write homepage copy",
        description: "Lead with what we do and who it's for. Keep the intro under 40 words.",
        status: "review",
        priority: "high",
        due: 1,
        subtasks: [
          ["Headline and intro", true],
          ["Services section", true],
          ["Customer quotes", false],
        ],
        comments: ["First draft is ready. Could someone check the services section?"],
      },
      {
        title: "Design homepage layout",
        status: "in_progress",
        priority: "high",
        due: 4,
        subtasks: [
          ["Desktop layout", true],
          ["Phone layout", false],
        ],
      },
      { title: "Compress images on the gallery page", status: "todo", priority: "low" },
      {
        title: "Shorten the contact form",
        description: "Ask only for name, email and message.",
        status: "todo",
        priority: "medium",
        due: 9,
      },
    ],
  },
  {
    name: "Spring event",
    description: "Open house for customers and neighbours.",
    color: "amber",
    tasks: [
      { title: "Book the venue", status: "done", priority: "urgent", due: -10 },
      {
        title: "Confirm catering",
        status: "in_progress",
        priority: "high",
        due: -1,
        comments: ["Waiting on the final headcount before I sign."],
      },
      {
        title: "Send invitations",
        status: "todo",
        priority: "high",
        due: 3,
        subtasks: [
          ["Finalize guest list", false],
          ["Write the email", false],
        ],
      },
      { title: "Print name badges", status: "todo", priority: "low", due: 20 },
    ],
  },
];

function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env.local and fill it in.`);
  return value;
}

function daysFromNow(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

async function main() {
  const { values: args } = parseArgs({
    options: { org: { type: "string" }, force: { type: "boolean", default: false } },
  });
  const clerk = createClerkClient({ secretKey: requireEnv("CLERK_SECRET_KEY") });
  const client = postgres(requireEnv("DATABASE_URL"), { prepare: false, max: 1 });
  const db = drizzle(client, { schema });

  try {
    let orgId = args.org;
    if (!orgId) {
      const { data: orgs } = await clerk.organizations.getOrganizationList({ limit: 20 });
      if (orgs.length === 0) {
        throw new Error("There are no Clerk organizations yet. Sign in to the app and create your team first.");
      }
      if (orgs.length > 1) {
        const list = orgs.map((org) => `  ${org.id}  ${org.name}`).join("\n");
        throw new Error(`Choose a team with --org:\n${list}`);
      }
      orgId = orgs[0].id;
    }

    const { data: memberships } = await clerk.organizations.getOrganizationMembershipList({
      organizationId: orgId,
      limit: 100,
    });
    const memberIds = memberships.flatMap((m) => m.publicUserData?.userId ?? []);
    if (!memberIds.length) throw new Error(`Organization ${orgId} has no members.`);

    const [{ value: existing }] = await db
      .select({ value: count() })
      .from(schema.projects)
      .where(eq(schema.projects.orgId, orgId));
    if (existing > 0 && !args.force) {
      console.log(`This team already has ${existing} project(s), so nothing was added. Use --force to add the samples anyway.`);
      return;
    }

    let turn = 0;
    const nextMember = () => memberIds[turn++ % memberIds.length];
    const start = Date.now();

    await db.transaction(async (tx) => {
      for (const { tasks: sampleTasks, ...project } of SAMPLES) {
        const [{ id: projectId }] = await tx
          .insert(schema.projects)
          .values({ ...project, orgId, createdBy: memberIds[0] })
          .returning();
        for (const [index, sample] of sampleTasks.entries()) {
          const { due, subtasks = [], comments = [], ...task } = sample;
          const [{ id: taskId }] = await tx
            .insert(schema.tasks)
            .values({
              ...task,
              orgId,
              projectId,
              dueDate: due === undefined ? null : daysFromNow(due),
              createdBy: memberIds[0],
              position: (index + 1) * 1024,
            })
            .returning();
          await tx.insert(schema.taskAssignees).values({ orgId, taskId, userId: nextMember() });
          if (subtasks.length) {
            await tx.insert(schema.subtasks).values(
              subtasks.map(([title, completed], i) => ({
                orgId,
                taskId,
                title,
                completed,
                createdAt: new Date(start + i),
              })),
            );
          }
          if (comments.length) {
            await tx
              .insert(schema.comments)
              .values(comments.map((body) => ({ orgId, taskId, body, authorId: nextMember() })));
          }
        }
      }
    });
    const taskCount = SAMPLES.reduce((sum, project) => sum + project.tasks.length, 0);
    console.log(`Added ${SAMPLES.length} projects and ${taskCount} tasks to ${orgId}.`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

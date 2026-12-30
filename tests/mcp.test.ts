import { PGlite } from "@electric-sql/pglite";
import { toClerkAuthInfo } from "@clerk/mcp-tools/next";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import * as schema from "@/db/schema";

const db = drizzle(new PGlite(), { schema });
const emailed = vi.hoisted(() => vi.fn());
/** Who belongs to which team, as Clerk would answer. */
let teams: Record<string, string[]>;

vi.mock("@/db", () => ({ getDb: () => db }));
vi.mock("@/actions/run", () => ({ emailLater: emailed }));
vi.mock("@/server/auth", () => ({ isOrgAdmin: async () => false }));
vi.mock("@/server/members", () => ({
  getMembers: async (orgId: string) =>
    teams[orgId].map((id) => ({ id, name: id.toUpperCase(), imageUrl: null })),
}));
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    users: {
      getOrganizationMembershipList: async ({ userId }: { userId: string }) => ({
        data: Object.keys(teams)
          .filter((id) => teams[id].includes(userId))
          .map((id) => ({ organization: { id } })),
      }),
    },
  }),
}));

const { registerTools } = await import("@/server/mcp/tools");
const projects = await import("@/server/services/projects");

type Tool = {
  config: { inputSchema: z.ZodType; annotations: { readOnlyHint: boolean } };
  callback: (input: unknown, request: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>;
};
const tools = new Map<string, Tool>();
registerTools({
  registerTool: (name: string, config: Tool["config"], callback: Tool["callback"]) =>
    tools.set(name, { config, callback }),
} as never);

/** Calls a tool the way the endpoint does, with a token for `userId` that names `orgId`. */
async function call(userId: string, orgId: string | null, name: string, input: object = {}) {
  const { config, callback } = tools.get(name)!;
  const auth = {
    isAuthenticated: true, tokenType: "oauth_token", id: "t", subject: userId,
    clientId: "claude", scopes: [], userId, orgId, getToken: async () => "token",
  };
  const authInfo = toClerkAuthInfo(auth as never, "token");
  return callback(config.inputSchema.parse(input), { http: { authInfo } });
}
async function ok(userId: string, name: string, input?: object) {
  const result = await call(userId, null, name, input);
  expect(result.isError, result.content[0].text).toBeUndefined();
  return JSON.parse(result.content[0].text);
}
async function refused(userId: string, orgId: string | null, name: string, input?: object) {
  const result = await call(userId, orgId, name, input);
  expect(result.isError).toBe(true);
  return result.content[0].text;
}
const lastEmailed = () =>
  emailed.mock.lastCall![0].map((n: { type: string; recipientId: string }) => `${n.type}:${n.recipientId}`).sort();

let projectId: string;
const project = async (name: string) =>
  (await projects.createProject({ userId: "ana", orgId: "org_a" }, { name, description: "", color: "teal" })).id;

beforeAll(() => migrate(db, { migrationsFolder: "drizzle" }));
beforeEach(async () => {
  await db.delete(schema.projects);
  emailed.mockReset();
  teams = { org_a: ["ana", "ben"], org_b: ["zed"] };
  projectId = await project("TLC");
});

describe("who a connection acts as", () => {
  it("keeps other teams out of every tool", async () => {
    const task = await ok("ana", "create_task", { projectId, title: "Secret" });
    expect(await ok("zed", "list_projects")).toEqual([]);
    expect((await ok("zed", "find_tasks", { text: "Secret" })).tasks).toEqual([]);
    expect((await ok("zed", "find_tasks", { projectId })).tasks).toEqual([]);
    expect((await ok("zed", "list_team_members")).map((m: { id: string }) => m.id)).toEqual(["zed"]);
    expect(await refused("zed", null, "get_task", { taskId: task.id })).toBe("Task not found.");
    expect(await refused("zed", null, "update_task", { taskId: task.id, title: "X" })).toBe("Task not found.");
    expect(await refused("zed", null, "add_comment", { taskId: task.id, body: "X" })).toBe("Task not found.");
    expect(await refused("zed", null, "create_task", { projectId, title: "X" })).toBe("Project not found.");
    expect(await ok("ana", "get_task", { taskId: task.id })).toMatchObject({ title: "Secret", comments: [] });
  });

  it("stops as soon as someone leaves the team, whatever their token says", async () => {
    expect((await call("ben", "org_a", "list_projects")).isError).toBeUndefined();
    teams.org_a = ["ana"];
    expect(await refused("ben", "org_a", "list_projects")).toMatch(/no longer a member/);
    expect(await refused("ben", null, "list_projects")).toMatch(/aren't in a team/);
    expect(await refused("zed", "org_a", "list_projects")).toMatch(/no longer a member/);
  });

  it("never guesses between two teams", async () => {
    teams.org_b.push("ana");
    expect(await refused("ana", null, "list_projects")).toMatch(/more than one team/);
    expect(JSON.parse((await call("ana", "org_b", "list_projects")).content[0].text)).toEqual([]);
  });

  it("refuses a request without a verified sign-in", async () => {
    const result = await tools.get("list_projects")!.callback({}, { http: {} });
    expect(result).toMatchObject({ isError: true });
  });
});

describe("tools", () => {
  it("offers nothing that deletes", () => {
    expect([...tools.keys()].sort()).toEqual([
      "add_comment", "create_task", "find_tasks", "get_task",
      "list_projects", "list_team_members", "update_task",
    ]);
  });

  it("creates, changes and comments on a task, and tells the right people", async () => {
    const created = await ok("ana", "create_task", {
      projectId, title: "Fix form", description: "Old", priority: "high", dueDate: "2027-01-05", assigneeIds: ["ben", "ana"],
    });
    expect(created).toMatchObject({
      title: "Fix form", description: "Old", priority: "high", dueDate: "2027-01-05", status: "todo",
      project: { name: "TLC" },
    });
    expect(created.assignees.map((p: { name: string }) => p.name).sort()).toEqual(["ANA", "BEN"]);
    expect(created.url).toContain(`/go/org_a/${projectId}/${created.id}`);
    expect(lastEmailed()).toEqual(["task_assigned:ben"]);

    const changed = await ok("ben", "update_task", {
      taskId: created.id, status: "review", dueDate: null, removeAssigneeIds: ["ben"],
    });
    expect(changed).toMatchObject({ title: "Fix form", description: "Old", status: "review", dueDate: null });
    expect(changed.assignees).toEqual([{ id: "ana", name: "ANA" }]);
    expect(lastEmailed()).toEqual(["status_changed:ana"]);

    const commented = await ok("ben", "add_comment", { taskId: created.id, body: "Done?" });
    expect(commented.comments).toMatchObject([{ author: { id: "ben" }, body: "Done?" }]);
    expect(lastEmailed()).toEqual(["comment_added:ana"]);
  });

  it("changes nothing when one of the new assignees isn't in the team", async () => {
    const { id: taskId } = await ok("ana", "create_task", { projectId, title: "T" });
    const error = await refused("ana", null, "update_task", {
      taskId, title: "New", addAssigneeIds: ["ben", "zed"],
    });
    expect(error).toMatch(/isn't a member/);
    expect(await ok("ana", "get_task", { taskId })).toMatchObject({ title: "T", assignees: [] });
  });

  it("can change only the assignees", async () => {
    const { id: taskId } = await ok("ana", "create_task", { projectId, title: "T" });
    expect((await ok("ana", "update_task", { taskId, addAssigneeIds: ["ben"] })).assignees).toHaveLength(1);
  });

  it("finds tasks by words, person, status and due date", async () => {
    const other = await project("100% Acme");
    await ok("ana", "create_task", { projectId, title: "Later", dueDate: "2027-02-01", assigneeIds: ["ben"] });
    await ok("ana", "create_task", { projectId, title: "Website copy", dueDate: "2027-01-01" });
    await ok("ana", "create_task", { projectId, title: "Finished", status: "done" });
    await ok("ana", "create_task", { projectId: other, title: "Undated", assigneeIds: ["ana"] });
    const titles = async (input: object) =>
      (await ok("ana", "find_tasks", input)).tasks.map((t: { title: string }) => t.title);

    expect(await titles({})).toEqual(["Website copy", "Later", "Undated"]);
    expect(await titles({ text: "tlc COPY" })).toEqual(["Website copy"]);
    expect(await titles({ text: "%" })).toEqual(["Undated"]);
    expect(await titles({ assignedToMe: true })).toEqual(["Undated"]);
    expect(await titles({ assigneeId: "ben" })).toEqual(["Later"]);
    expect(await titles({ status: ["done"] })).toEqual(["Finished"]);
    expect(await titles({ dueBefore: "2027-01-02" })).toEqual(["Website copy"]);
    await projects.setProjectArchived({ userId: "ana", orgId: "org_a" }, other, true);
    expect(await titles({ text: "Undated" })).toEqual([]);
    expect(await titles({ projectId: other })).toEqual(["Undated"]);
  });
});

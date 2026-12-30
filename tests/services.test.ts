import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import type { Status } from "@/lib/constants";

const db = drizzle(new PGlite(), { schema });
const send = vi.fn();

vi.mock("@/db", () => ({ getDb: () => db }));
vi.mock("@/server/members", () => ({
  getMembers: async (orgId: string) =>
    orgId === "org_a"
      ? ["ana", "ben", "cai"].map((id) => ({ id, name: id.toUpperCase(), imageUrl: null }))
      : [{ id: "zed", name: "ZED", imageUrl: null }],
  getEmailAddresses: async (ids: string[]) => new Map(ids.map((id) => [id, `${id}@example.com`])),
}));
vi.mock("resend", () => ({
  Resend: class {
    batch = { send };
  },
}));

const blob = vi.hoisted(() => ({ del: vi.fn(), head: vi.fn(), get: vi.fn(), issueSignedToken: vi.fn() }));
vi.mock("@vercel/blob", () => ({ ...blob, BlobNotFoundError: class extends Error {} }));
let session: { userId: string; orgId: string } | null = null;
let admin = true;
vi.mock("@/server/auth", () => ({ getOrgContext: async () => session, isOrgAdmin: async () => admin }));
const invites = vi.hoisted(() => ({
  getOrganizationInvitation: vi.fn(),
  getOrganizationInvitationList: vi.fn(),
  revokeOrganizationInvitation: vi.fn(),
  createOrganizationInvitation: vi.fn(),
}));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: async () => ({ organizations: invites }) }));

const projects = await import("@/server/services/projects");
const { groupByDue } = await import("@/lib/my-tasks");
const tasks = await import("@/server/services/tasks");
const notifications = await import("@/server/services/notifications");
const attachments = await import("@/server/services/attachments");
const { listUnansweredInvites, sendInvitationReminder } = await import("@/server/services/invitations");
const { GET: acceptInvitation } = await import("@/app/accept-invitation/route");
const { GET: openFile } = await import("@/app/api/attachments/[id]/route");
const { POST: signFile } = await import("@/app/api/attachments/upload/route");
const { renderEmail, sendNotificationEmails } = await import("@/server/email");

const ana = { userId: "ana", orgId: "org_a" };
const ben = { userId: "ben", orgId: "org_a" };
const cai = { userId: "cai", orgId: "org_a" };
const zed = { userId: "zed", orgId: "org_b" };

let projectId: string;

const add = async (title: string, status: Status = "todo", assigneeId?: string) =>
  (await tasks.createTask(ana, { projectId, title, status, assigneeIds: assigneeId ? [assigneeId] : [] })).taskId;
const column = async (status: Status) =>
  (await tasks.listTasks(ana, projectId)).filter((t) => t.status === status).map((t) => t.title);
const recipients = (rows: { recipientId: string; type: string }[]) =>
  rows.map((row) => `${row.type}:${row.recipientId}`).sort();

beforeAll(() => migrate(db, { migrationsFolder: "drizzle" }));
beforeEach(async () => {
  await db.delete(schema.projects);
  await db.delete(schema.userSettings);
  send.mockReset().mockResolvedValue({ data: {}, error: null });
  for (const mock of Object.values(blob)) mock.mockReset();
  blob.head.mockResolvedValue({ size: 5 });
  vi.stubEnv("BLOB_STORE_ID", "store_test");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "App <app@example.com>");
  vi.stubEnv("APP_URL", "https://app.example.com/");
  projectId = (await projects.createProject(ana, { name: "P", description: "", color: "teal" })).id;
});

describe("team isolation", () => {
  it("hides one team's data from another and refuses its changes", async () => {
    const taskId = await add("Secret");
    await tasks.addSubtask(ana, taskId, "Step");
    const { subtasks } = await tasks.getTaskDetail(ana, taskId);

    expect(await projects.listProjects(zed)).toEqual([]);
    expect(await projects.getProject(zed, projectId)).toBeNull();
    expect(await tasks.listTasks(zed, projectId)).toEqual([]);
    expect((await tasks.countTasks(zed)).size).toBe(0);
    const attempts = [
      () => tasks.getTaskDetail(zed, taskId),
      () => tasks.createTask(zed, { projectId, title: "x", status: "todo" }),
      () => tasks.updateTask(zed, taskId, { title: "x" }),
      () => tasks.moveTask(zed, taskId, "done", null),
      () => tasks.setAssigned(zed, taskId, "zed", true),
      () => tasks.setAssigned(zed, taskId, "ana", false),
      () => tasks.addSubtask(zed, taskId, "x"),
      () => tasks.updateSubtask(zed, subtasks[0].id, { completed: true }),
      () => tasks.deleteSubtask(zed, subtasks[0].id),
      () => tasks.addComment(zed, taskId, "x"),
      () => tasks.deleteTask(zed, taskId),
      () => projects.updateProject(zed, projectId, { name: "x", description: "", color: "teal" }),
      () => projects.setProjectArchived(zed, projectId, true),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow("not found");
    expect((await tasks.getTaskDetail(ana, taskId)).task.title).toBe("Secret");
  });

  it("only assigns tasks to members of the team", async () => {
    await expect(add("T", "todo", "zed")).rejects.toThrow("isn't a member");
    const taskId = await add("T");
    await expect(tasks.setAssigned(ana, taskId, "zed", true)).rejects.toThrow("isn't a member");
  });
});

describe("notifications", () => {
  it("tells each person added to a task, but not when you assign yourself", async () => {
    const { notifications: created } = await tasks.createTask(ana, {
      projectId, title: "T", status: "todo", assigneeIds: ["ben"],
    });
    expect(recipients(created)).toEqual(["task_assigned:ben"]);
    const taskId = created[0].taskId;
    expect(recipients(await tasks.setAssigned(ana, taskId, "ana", true))).toEqual([]);
    expect(recipients(await tasks.setAssigned(ana, taskId, "cai", true))).toEqual(["task_assigned:cai"]);
    expect(recipients(await tasks.setAssigned(ana, taskId, "cai", true))).toEqual([]);
    expect((await tasks.getTaskDetail(ana, taskId)).task.assigneeIds).toEqual(["ben", "ana", "cai"]);
  });

  it("alerts everyone assigned, and stops once someone is taken off", async () => {
    const taskId = await add("T", "todo", "ben");
    await tasks.setAssigned(ana, taskId, "cai", true);
    expect(recipients(await tasks.addComment(ana, taskId, "Hi"))).toEqual(["comment_added:ben", "comment_added:cai"]);
    expect(recipients(await tasks.moveTask(ana, taskId, "review", null))).toEqual(["status_changed:ben", "status_changed:cai"]);
    expect(await tasks.setAssigned(ana, taskId, "ben", false)).toEqual([]);
    expect(recipients(await tasks.addComment(ana, taskId, "Hi"))).toEqual(["comment_added:cai"]);
  });

  it("tells the assignee and the creator about a status change, never the person who made it", async () => {
    const taskId = await add("T", "todo", "ben");
    expect(recipients(await tasks.updateTask(ben, taskId, { status: "review" }))).toEqual(["status_changed:ana"]);
    expect(recipients(await tasks.moveTask(cai, taskId, "done", null))).toEqual(["status_changed:ana", "status_changed:ben"]);
    expect(await tasks.moveTask(cai, taskId, "done", null)).toEqual([]);
    expect(await tasks.updateTask(cai, taskId, { title: "New", priority: "high" })).toEqual([]);
  });

  it("tells everyone in the conversation about a comment, except its author", async () => {
    const taskId = await add("T", "todo", "ben");
    expect(recipients(await tasks.addComment(cai, taskId, "Hi"))).toEqual(["comment_added:ana", "comment_added:ben"]);
    expect(recipients(await tasks.addComment(ben, taskId, "Hey"))).toEqual(["comment_added:ana", "comment_added:cai"]);
  });

  it("counts unread per person and marks one or all read", async () => {
    const taskId = await add("T", "todo", "ben");
    await tasks.addComment(ana, taskId, "One");
    await tasks.addComment(ana, taskId, "Two");
    const feed = await notifications.getNotificationFeed(ben);
    expect(feed.unreadCount).toBe(3);
    expect(feed.items.map((i) => i.data.excerpt)).toEqual(["Two", "One", undefined]);
    await notifications.markNotificationsRead(ana, feed.items[0].id);
    expect((await notifications.getNotificationFeed(ben)).unreadCount).toBe(3);
    await notifications.markNotificationsRead(ben, feed.items[0].id);
    expect((await notifications.getNotificationFeed(ben)).unreadCount).toBe(2);
    await notifications.markNotificationsRead(ben);
    expect((await notifications.getNotificationFeed(ben)).unreadCount).toBe(0);
  });
});

describe("email", () => {
  it("skips people who turned email alerts off and still notifies them in the app", async () => {
    const taskId = await add("T", "todo", "ben");
    expect(await notifications.getEmailAlerts("ben")).toBe(true);
    await notifications.setEmailAlerts("ben", false);
    expect(await notifications.getEmailAlerts("ben")).toBe(false);

    await sendNotificationEmails(await tasks.addComment(cai, taskId, "Hi"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].map((m: { to: string }) => m.to)).toEqual(["ana@example.com"]);
    expect((await notifications.getNotificationFeed(ben)).items[0].type).toBe("comment_added");

    await notifications.setEmailAlerts("ben", true);
    await sendNotificationEmails(await tasks.addComment(ana, taskId, "Hi"));
    expect(send.mock.calls[1][0].map((m: { to: string }) => m.to).sort()).toEqual(["ben@example.com", "cai@example.com"]);
  });

  it("never throws when Resend fails or isn't configured", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { notifications: rows } = await tasks.createTask(ana, { projectId, title: "T", status: "todo", assigneeIds: ["ben"] });
    send.mockRejectedValueOnce(new Error("down"));
    await sendNotificationEmails(rows);
    vi.stubEnv("RESEND_API_KEY", "");
    await sendNotificationEmails(rows);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("escapes what people typed and links to the task", () => {
    const email = renderEmail(
      { type: "comment_added", orgId: "org_a", taskId: "t1", data: { actorName: "<b>Ana", excerpt: "<script>" } },
      { title: "A & B\nC", projectId: "p1", projectName: "P" },
    );
    expect(email.html).not.toMatch(/<script>|<b>Ana/);
    expect(email.html).toContain("https://app.example.com/go/org_a/p1/t1");
    expect(email.subject).toBe("<b>Ana commented on a task: A & B C");
  });

  it("leaves the address out when someone has no name, so it doesn't look like phishing", () => {
    const email = renderEmail(
      { type: "task_assigned", orgId: "org_a", taskId: "t1", data: { actorName: "pjw@example.com" } },
      { title: "T", projectId: "p1", projectName: "P" },
    );
    expect(email.subject).toBe("pjw assigned you a task: T");
    expect(email.text + email.html).not.toContain("pjw@example.com");
  });
});

it("keeps the person each task was assigned to before tasks could have several", async () => {
  const old = new PGlite();
  const run = (name: string) => old.exec(readFileSync(`drizzle/${name}.sql`, "utf8"));
  await run("0000_init");
  await run("0001_attachments");
  await old.exec(`
    insert into projects (id, org_id, name, created_by) values ('00000000-0000-4000-8000-000000000001', 'org_a', 'P', 'ana');
    insert into tasks (org_id, project_id, title, assignee_id, created_by, position) values
      ('org_a', '00000000-0000-4000-8000-000000000001', 'Assigned', 'ben', 'ana', 1),
      ('org_a', '00000000-0000-4000-8000-000000000001', 'Unassigned', null, 'ana', 2);
  `);
  await run("0002_task_assignees");
  const { rows } = await old.query(
    "select t.title, a.org_id, a.user_id from task_assignees a join tasks t on t.id = a.task_id",
  );
  expect(rows).toEqual([{ title: "Assigned", org_id: "org_a", user_id: "ben" }]);
});

describe("board order", () => {
  it("places cards at the top, between others and at the end", async () => {
    const a = await add("A");
    const b = await add("B");
    const c = await add("C");
    await tasks.moveTask(ana, c, "todo", null);
    expect(await column("todo")).toEqual(["C", "A", "B"]);
    await tasks.moveTask(ana, b, "todo", c);
    expect(await column("todo")).toEqual(["C", "B", "A"]);
    await tasks.moveTask(ana, a, "done", null);
    await tasks.updateTask(ana, c, { status: "done" });
    expect(await column("done")).toEqual(["A", "C"]);
  });

  it("keeps the order after many moves into the same gap", async () => {
    const first = await add("First");
    const others = [await add("X"), await add("Y")];
    await add("Last");
    for (let i = 0; i < 80; i++) await tasks.moveTask(ana, others[i % 2], "todo", first);
    expect(await column("todo")).toEqual(["First", "Y", "X", "Last"]);
  });
});

describe("files", () => {
  const input = { name: "plan.pdf", contentType: "application/pdf", size: 5 };
  const upload = async (taskId: string, extra = {}) => {
    const { id } = await attachments.startUpload(ana, { taskId, ...input, ...extra });
    await attachments.finishUpload(ana, id);
    return id;
  };
  const open = (id: string, query = "", headers = {}) =>
    openFile(new Request(`https://app.example.com/api/attachments/${id}${query}`, { headers }), {
      params: Promise.resolve({ id }),
    });
  const serve = (headers = {}) =>
    blob.get.mockImplementation(async () => ({
      statusCode: 200,
      stream: new Response("hello").body,
      headers: new Headers({ "content-length": "5", ...headers }),
      blob: { etag: '"e"' },
    }));

  it("lists a file only once it has arrived", async () => {
    const taskId = await add("T");
    const { id, path } = await attachments.startUpload(ana, { taskId, ...input });
    expect(path).toBe(`org_a/${taskId}/${id}`);
    expect((await tasks.getTaskDetail(ana, taskId)).attachments).toEqual([]);
    await expect(attachments.getAttachment(ana, id)).rejects.toThrow("not found");
    await attachments.finishUpload(ana, id);
    const detail = await tasks.getTaskDetail(ben, taskId);
    expect(detail.attachments).toMatchObject([{ id, name: "plan.pdf", size: 5, uploadedBy: "ana" }]);
    expect(detail.task.attachmentCount).toBe(1);
  });

  it("keeps one team's files from another", async () => {
    const taskId = await add("T");
    const id = await upload(taskId);
    const { id: pending, path } = await attachments.startUpload(ana, { taskId, ...input });
    for (const attempt of [
      () => attachments.startUpload(zed, { taskId, ...input }),
      () => attachments.signUpload(zed, pending, path),
      () => attachments.finishUpload(zed, pending),
      () => attachments.getAttachment(zed, id),
      () => attachments.deleteAttachment(zed, id),
    ]) {
      await expect(attempt()).rejects.toThrow("not found");
    }
    expect(await attachments.listFiles(zed, taskId)).toEqual([]);

    session = zed;
    expect((await open(id)).status).toBe(404);
    session = null;
    expect((await open(id)).status).toBe(401);
    expect(blob.get).not.toHaveBeenCalled();
    expect(blob.del).not.toHaveBeenCalled();
    expect(blob.issueSignedToken).not.toHaveBeenCalled();
  });

  it("signs only the announced upload, for the person who started it", async () => {
    const scope = Buffer.from(JSON.stringify({ storeId: "test", operations: ["put"] })).toString("base64url");
    blob.issueSignedToken.mockResolvedValue({ delegationToken: `${scope}.s`, clientSigningToken: "k" });
    const { id, path } = await attachments.startUpload(ana, { taskId: await add("T"), ...input });
    const sign = (pathname: string) =>
      signFile(
        new Request("https://app.example.com/api/attachments/upload", {
          method: "POST",
          body: JSON.stringify({
            type: "blob.generate-presigned-url",
            payload: { pathname, clientPayload: id, multipart: false },
          }),
        }),
      );
    session = ben;
    expect((await sign(path)).status).toBe(404);
    session = ana;
    expect((await sign("org_a/other")).status).toBe(404);
    expect(blob.issueSignedToken).not.toHaveBeenCalled();
    expect((await sign(path)).status).toBe(200);
    expect(blob.issueSignedToken.mock.calls[0][0]).toMatchObject({
      pathname: path, operations: ["put"], maximumSizeInBytes: 5,
    });
    await attachments.finishUpload(ana, id);
    expect((await sign(path)).status).toBe(404);
  });

  it("shows safe types in the browser and downloads the rest", async () => {
    session = ana;
    const taskId = await add("T");
    serve();
    const pdf = await upload(taskId, { name: 'Über "plan".pdf' });
    const shown = await open(pdf);
    expect(await shown.text()).toBe("hello");
    expect(shown.headers.get("content-disposition")).toBe(
      "inline; filename=\"_ber _plan_.pdf\"; filename*=UTF-8''%C3%9Cber%20%22plan%22.pdf",
    );
    expect(shown.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await open(pdf, "?download")).headers.get("content-disposition")).toMatch(/^attachment/);
    for (const contentType of ["text/html", "image/svg+xml"]) {
      const id = await upload(taskId, { contentType });
      expect((await open(id)).headers.get("content-disposition")).toMatch(/^attachment/);
    }
    serve({ "content-range": "bytes 0-4/50" });
    expect((await open(pdf, "", { range: "bytes=0-4" })).status).toBe(206);
    expect(blob.get.mock.lastCall![1].headers.get("range")).toBe("bytes=0-4");
  });

  it("deletes the stored file first, so a failure can be tried again", async () => {
    const taskId = await add("T");
    const id = await upload(taskId);
    blob.del.mockRejectedValueOnce(new Error("down"));
    await expect(attachments.deleteAttachment(ana, id)).rejects.toThrow("down");
    expect((await tasks.getTaskDetail(ana, taskId)).attachments).toHaveLength(1);
    await attachments.deleteAttachment(ben, id);
    expect(blob.del).toHaveBeenLastCalledWith(`org_a/${taskId}/${id}`);
    expect((await tasks.getTaskDetail(ana, taskId)).attachments).toEqual([]);
  });

  it("cleans up only old uploads that never finished", async () => {
    const taskId = await add("T");
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    const done = await upload(taskId);
    const { path } = await attachments.startUpload(ana, { taskId, ...input });
    await db.update(schema.attachments).set({ createdAt: old });
    const { id: recent } = await attachments.startUpload(ana, { taskId, ...input });
    await attachments.removeAbandonedUploads(ana);
    expect(blob.del).toHaveBeenCalledWith([path]);
    const left = await db.select().from(schema.attachments);
    expect(left.map((row) => row.id).sort()).toEqual([done, recent].sort());
  });

  it("explains when storage isn't connected", async () => {
    vi.stubEnv("BLOB_STORE_ID", "");
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    await expect(attachments.startUpload(ana, { taskId: await add("T"), ...input })).rejects.toThrow("isn't set up");
  });
});

describe("invite reminders", () => {
  const invitation = {
    id: "orginv_1", emailAddress: "new@example.com", role: "org:member", status: "pending",
    publicMetadata: {}, privateMetadata: {},
  };
  beforeEach(() => {
    admin = true;
    for (const mock of Object.values(invites)) mock.mockReset();
    invites.getOrganizationInvitation.mockResolvedValue(invitation);
  });

  it("replaces the invite with a new one that leads into the app", async () => {
    await sendInvitationReminder(ana, "orginv_1");
    expect(invites.getOrganizationInvitation).toHaveBeenCalledWith({ organizationId: "org_a", invitationId: "orginv_1" });
    expect(invites.revokeOrganizationInvitation).toHaveBeenCalledWith({
      organizationId: "org_a", invitationId: "orginv_1", requestingUserId: "ana",
    });
    expect(invites.createOrganizationInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org_a", emailAddress: "new@example.com", role: "org:member", inviterUserId: "ana",
        redirectUrl: "https://app.example.com/accept-invitation",
      }),
    );
    expect(invites.revokeOrganizationInvitation.mock.invocationCallOrder[0]).toBeLessThan(
      invites.createOrganizationInvitation.mock.invocationCallOrder[0],
    );
  });

  it("refuses people who aren't admins, and invites that were already used", async () => {
    admin = false;
    await expect(sendInvitationReminder(ben, "orginv_1")).rejects.toThrow("Only team admins");
    expect(invites.getOrganizationInvitation).not.toHaveBeenCalled();
    admin = true;
    invites.getOrganizationInvitation.mockResolvedValue({ ...invitation, status: "accepted" });
    await expect(sendInvitationReminder(ana, "orginv_1")).rejects.toThrow("no longer pending");
    expect(invites.revokeOrganizationInvitation).not.toHaveBeenCalled();
  });

  it("keeps the old invite when cancelling fails, and says so when only the new one fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    invites.revokeOrganizationInvitation.mockRejectedValueOnce(new Error("down"));
    await expect(sendInvitationReminder(ana, "orginv_1")).rejects.toThrow("down");
    expect(invites.createOrganizationInvitation).not.toHaveBeenCalled();
    invites.createOrganizationInvitation.mockRejectedValueOnce(new Error("limit"));
    await expect(sendInvitationReminder(ana, "orginv_1")).rejects.toThrow("Invite new@example.com again");
  });

  it("replaces an expired invite without cancelling it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    invites.getOrganizationInvitation.mockResolvedValue({ ...invitation, status: "expired" });
    await sendInvitationReminder(ana, "orginv_1");
    expect(invites.revokeOrganizationInvitation).not.toHaveBeenCalled();
    expect(invites.createOrganizationInvitation).toHaveBeenCalledOnce();
    invites.createOrganizationInvitation.mockRejectedValueOnce(new Error("limit"));
    await expect(sendInvitationReminder(ana, "orginv_1")).rejects.toThrow("try again");
  });

  it("lists each unanswered address once, by its newest invite, to admins only", async () => {
    const row = (id: string, emailAddress: string, status: string, createdAt: number) => ({
      ...invitation, id, emailAddress, status, createdAt,
    });
    invites.getOrganizationInvitationList.mockResolvedValue({
      data: [
        row("reminded", "a@example.com", "pending", 5),
        row("old", "A@example.com", "revoked", 1),
        row("lapsed", "b@example.com", "expired", 2),
        row("joined", "c@example.com", "accepted", 4),
        row("joined-old", "c@example.com", "expired", 1),
        row("cancelled", "d@example.com", "revoked", 3),
      ],
    });
    const listed = await listUnansweredInvites(ana);
    expect(listed.map((i) => [i.id, i.expired])).toEqual([["reminded", false], ["lapsed", true]]);
    admin = false;
    expect(await listUnansweredInvites(ben)).toEqual([]);
    expect(invites.getOrganizationInvitationList).toHaveBeenCalledOnce();
  });

  it("sends each invited person to the right page with their ticket", () => {
    const land = (status: string) =>
      acceptInvitation(
        new NextRequest(`https://app.example.com/accept-invitation?__clerk_ticket=t&__clerk_status=${status}`),
      ).headers.get("location");
    expect(land("sign_up")).toBe("https://app.example.com/sign-up?__clerk_ticket=t&__clerk_status=sign_up");
    expect(land("sign_in")).toBe("https://app.example.com/sign-in?__clerk_ticket=t&__clerk_status=sign_in");
    expect(land("complete")).toBe("https://app.example.com/");
  });
});

describe("deleting comments", () => {
  afterEach(() => {
    admin = true;
  });

  it("lets authors delete their own and admins delete anyone's", async () => {
    const taskId = await add("T");
    for (const body of ["one", "two"]) await tasks.addComment(ben, taskId, body);
    const [one, two] = (await tasks.getTaskDetail(ana, taskId)).comments;

    admin = false;
    const allowed = async (ctx: typeof ana) =>
      (await tasks.getTaskDetail(ctx, taskId)).comments.map((c) => c.canDelete);
    expect(await allowed(cai)).toEqual([false, false]);
    expect(await allowed(ben)).toEqual([true, true]);
    await expect(tasks.deleteComment(cai, one.id)).rejects.toThrow("Only the person who wrote");
    expect(await tasks.deleteComment(ben, one.id)).toBe(taskId);

    admin = true;
    await expect(tasks.deleteComment(zed, two.id)).rejects.toThrow("not found");
    expect((await tasks.getTaskDetail(ana, taskId)).comments.map((c) => c.body)).toEqual(["two"]);
    await tasks.deleteComment(ana, two.id);
    expect((await tasks.getTaskDetail(ana, taskId)).comments).toEqual([]);
    await expect(tasks.deleteComment(ana, two.id)).rejects.toThrow("not found");
  });

  it("sends no alert, and takes back only the alerts that quote the comment", async () => {
    const taskId = await add("T", "todo", "cai");
    await tasks.addComment(ben, taskId, "keep");
    await tasks.addComment(ben, taskId, "remove");
    const { comments } = await tasks.getTaskDetail(ben, taskId);
    await tasks.deleteComment(ana, comments[1].id);

    const left = await db.select().from(schema.notifications);
    expect(left.filter((n) => n.type === "comment_added").map((n) => `${n.recipientId}:${n.data.excerpt}`).sort())
      .toEqual(["ana:keep", "cai:keep"]);
    expect(left.filter((n) => n.type !== "comment_added").map((n) => n.recipientId)).toEqual(["cai"]);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("my tasks", () => {
  it("lists only the caller's unfinished tasks, from every active project of the team", async () => {
    const other = await projects.createProject(ana, { name: "Other", description: "", color: "rose" });
    const archived = await projects.createProject(ana, { name: "Old", description: "", color: "teal" });
    await add("Mine", "review", "ben");
    await add("Finished", "done", "ben");
    await add("Someone else's", "todo", "cai");
    await add("Unassigned");
    for (const project of [other, archived]) {
      await tasks.createTask(ana, { projectId: project.id, title: `In ${project.name}`, status: "todo", assigneeIds: ["ben"] });
    }
    await projects.setProjectArchived(ana, archived.id, true);

    const mine = await tasks.listMyTasks(ben);
    expect(mine.map((t) => [t.title, t.projectName, t.projectColor])).toEqual([
      ["Mine", "P", "teal"],
      ["In Other", "Other", "rose"],
    ]);
    await tasks.setAssigned(ana, mine[0].id, "cai", true);
    for (const person of [ben, cai]) {
      expect((await tasks.listMyTasks(person))[0]).toMatchObject({ title: "Mine", assigneeIds: ["ben", "cai"] });
    }
    expect(await tasks.listMyTasks({ userId: "ben", orgId: "org_b" })).toEqual([]);
  });

  it("groups by due date, then puts the most urgent first", () => {
    const task = (dueDate: string | null, priority: "low" | "urgent" = "low") => ({ dueDate, priority });
    const groups = groupByDue(
      [task(null), task("2027-01-06"), task("2026-12-30"), task("2026-12-30", "urgent"), task("2027-01-05"), task("2026-12-28")],
      "2026-12-29",
    );
    expect(groups).toEqual([
      { label: "Overdue", tasks: [task("2026-12-28")] },
      { label: "Next 7 days", tasks: [task("2026-12-30", "urgent"), task("2026-12-30"), task("2027-01-05")] },
      { label: "Later", tasks: [task("2027-01-06")] },
      { label: "No due date", tasks: [task(null)] },
    ]);
  });
});

it("deletes a task together with its subtasks, comments and notifications", async () => {
  const taskId = await add("T", "todo", "ben");
  await tasks.addSubtask(ana, taskId, "S");
  await tasks.addComment(ana, taskId, "C");
  await tasks.deleteTask(ana, taskId);
  for (const table of [schema.taskAssignees, schema.subtasks, schema.comments, schema.notifications]) {
    expect(await db.select().from(table).where(eq(table.taskId, taskId))).toEqual([]);
  }
});

it("lists projects alphabetically, ignoring case", async () => {
  for (const name of ["Zeta", "aaapolymer", "Beta"]) {
    await projects.createProject(ana, { name, description: "", color: "teal" });
  }
  const names = (await projects.listProjects(ana)).map((p) => p.name);
  expect(names).toEqual(["aaapolymer", "Beta", "P", "Zeta"]);
});

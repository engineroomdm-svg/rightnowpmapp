import "server-only";
import type { CallToolResult, McpServer, ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import { emailLater } from "@/actions/run";
import { PRIORITIES, STATUSES } from "@/lib/constants";
import { commentBody, dueDate, taskDescription, taskTitle, userId } from "@/lib/task-input";
import type { Member, TaskItem } from "@/lib/types";
import { appUrl } from "../app-url";
import type { OrgContext } from "../auth";
import { AppError } from "../errors";
import { getMembers } from "../members";
import { listProjects } from "../services/projects";
import * as tasks from "../services/tasks";
import { getMcpContext } from "./auth";

const MAX_RESULTS = 100;

const status = z.enum(STATUSES);
const priority = z.enum(PRIORITIES);
const personIds = z.array(userId).max(100);

const readOnly = { readOnlyHint: true, openWorldHint: false };
const addsOnly = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const overwrites = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

/** Runs a tool as the signed-in person, and turns failures into a message Claude can act on. */
async function run(
  request: ServerContext,
  handler: (ctx: OrgContext) => Promise<unknown>,
): Promise<CallToolResult> {
  try {
    const result = await handler(await getMcpContext(request));
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  } catch (error) {
    if (!(error instanceof AppError)) console.error("MCP tool failed:", error);
    const text = error instanceof AppError ? error.message : "Something went wrong. Try again.";
    return { content: [{ type: "text", text }], isError: true };
  }
}

const person = (members: Member[], id: string) => ({
  id,
  name: members.find((member) => member.id === id)?.name ?? "Former teammate",
});

function describeTask(ctx: OrgContext, members: Member[], task: TaskItem, projectName: string) {
  return {
    id: task.id,
    title: task.title,
    project: { id: task.projectId, name: projectName },
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    assignees: task.assigneeIds.map((id) => person(members, id)),
    subtasks: { done: task.subtaskDone, total: task.subtaskTotal },
    comments: task.commentCount,
    files: task.attachmentCount,
    url: `${appUrl()}/go/${ctx.orgId}/${task.projectId}/${task.id}`,
  };
}

async function readTask(ctx: OrgContext, taskId: string) {
  const [detail, members, projects] = await Promise.all([
    tasks.getTaskDetail(ctx, taskId),
    getMembers(ctx.orgId),
    listProjects(ctx),
  ]);
  const { task } = detail;
  const projectName = projects.find((project) => project.id === task.projectId)?.name ?? "";
  return {
    ...describeTask(ctx, members, task, projectName),
    description: task.description,
    subtasks: detail.subtasks.map(({ title, completed }) => ({ title, completed })),
    comments: detail.comments.map(({ authorId, body, createdAt }) => ({
      author: person(members, authorId),
      body,
      createdAt,
    })),
    files: detail.attachments.map(({ name, size }) => ({ name, size })),
  };
}

export const instructions = `RightNow Projects is a team's project and task tracker. Everything here acts as the signed-in person, in the team they connected.
Look up ids with list_projects, find_tasks and list_team_members instead of guessing them. When a name matches more than one project, task or person, ask which one is meant.
Assigning someone, changing a status and commenting notify teammates in the app and by email. Nothing here can delete tasks, comments or projects.`;

export function registerTools(server: McpServer) {
  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description: "Lists the team's projects with their task counts.",
      inputSchema: z.object({
        includeArchived: z.boolean().default(false).describe("Also list archived projects."),
      }),
      annotations: readOnly,
    },
    ({ includeArchived }, request) =>
      run(request, async (ctx) => {
        const [projects, counts] = await Promise.all([listProjects(ctx), tasks.countTasks(ctx)]);
        return projects
          .filter((project) => includeArchived || !project.archivedAt)
          .map(({ id, name, description, archivedAt }) => ({
            id,
            name,
            description,
            archived: archivedAt !== null,
            tasks: { done: counts.get(id)?.done ?? 0, total: counts.get(id)?.total ?? 0 },
          }));
      }),
  );

  server.registerTool(
    "list_team_members",
    {
      title: "List team members",
      description: "Lists the people in the team, for assigning tasks. The signed-in person is marked with isMe.",
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    (_input, request) =>
      run(request, async (ctx) =>
        (await getMembers(ctx.orgId)).map(({ id, name }) => ({ id, name, isMe: id === ctx.userId })),
      ),
  );

  server.registerTool(
    "find_tasks",
    {
      title: "Find tasks",
      description: `Finds tasks across the team's projects, soonest due date first. All filters are optional and combine. Without a status, finished tasks are left out. Without a projectId, archived projects are left out. Returns up to ${MAX_RESULTS} tasks, and hasMore says if there are others.`,
      inputSchema: z.object({
        text: z.string().trim().min(1).max(200).optional().describe("Words to look for in the title, description or project name."),
        projectId: z.uuid().optional(),
        assignedToMe: z.boolean().default(false).describe("Only the signed-in person's own tasks."),
        assigneeId: userId.optional().describe("Only tasks assigned to this team member."),
        status: z.array(status).min(1).optional(),
        dueBefore: dueDate.optional().describe("Only tasks due before this date, YYYY-MM-DD."),
      }),
      annotations: readOnly,
    },
    ({ assignedToMe, assigneeId, ...filters }, request) =>
      run(request, async (ctx) => {
        const [found, members] = await Promise.all([
          tasks.findTasks(ctx, {
            ...filters,
            assigneeIds: [...(assignedToMe ? [ctx.userId] : []), ...(assigneeId ? [assigneeId] : [])],
            limit: MAX_RESULTS + 1,
          }),
          getMembers(ctx.orgId),
        ]);
        return {
          tasks: found
            .slice(0, MAX_RESULTS)
            .map((task) => describeTask(ctx, members, task, task.projectName)),
          hasMore: found.length > MAX_RESULTS,
        };
      }),
  );

  server.registerTool(
    "get_task",
    {
      title: "Get task",
      description: "Reads one task with its description, subtasks, comments and file names.",
      inputSchema: z.object({ taskId: z.uuid() }),
      annotations: readOnly,
    },
    ({ taskId }, request) => run(request, (ctx) => readTask(ctx, taskId)),
  );

  server.registerTool(
    "create_task",
    {
      title: "Create task",
      description: "Adds a task to a project. Everyone assigned, other than the signed-in person, is notified.",
      inputSchema: z.object({
        projectId: z.uuid(),
        title: taskTitle,
        description: taskDescription.optional(),
        status: status.default("todo"),
        priority: priority.default("medium"),
        dueDate: dueDate.optional().describe("YYYY-MM-DD."),
        assigneeIds: personIds.default([]).describe("Ids from list_team_members."),
      }),
      annotations: addsOnly,
    },
    (input, request) =>
      run(request, async (ctx) => {
        const { taskId, notifications } = await tasks.createTask(ctx, input);
        emailLater(notifications);
        return readTask(ctx, taskId);
      }),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update task",
      description:
        "Changes a task. Only the fields given change. A new description replaces the old one, so read the task first and keep what should stay. Assigning people and changing the status notify teammates.",
      inputSchema: z.object({
        taskId: z.uuid(),
        title: taskTitle.optional(),
        description: taskDescription.optional(),
        status: status.optional(),
        priority: priority.optional(),
        dueDate: dueDate.nullable().optional().describe("YYYY-MM-DD, or null to remove it."),
        addAssigneeIds: personIds.default([]),
        removeAssigneeIds: personIds.default([]),
      }),
      annotations: overwrites,
    },
    ({ taskId, addAssigneeIds, removeAssigneeIds, ...patch }, request) =>
      run(request, async (ctx) => {
        emailLater(
          await tasks.updateTask(ctx, taskId, patch, { add: addAssigneeIds, remove: removeAssigneeIds }),
        );
        return readTask(ctx, taskId);
      }),
  );

  server.registerTool(
    "add_comment",
    {
      title: "Add comment",
      description:
        "Comments on a task as the signed-in person. The people assigned, the task's creator and earlier commenters are notified.",
      inputSchema: z.object({ taskId: z.uuid(), body: commentBody }),
      annotations: addsOnly,
    },
    ({ taskId, body }, request) =>
      run(request, async (ctx) => {
        emailLater(await tasks.addComment(ctx, taskId, body));
        return readTask(ctx, taskId);
      }),
  );
}

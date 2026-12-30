# RightNow Projects

Team projects and tasks: list and board views, a task drawer with subtasks, files and comments, and in-app and email notifications.

Next.js 16 (App Router), Tailwind CSS, shadcn/ui, Clerk Organizations, PostgreSQL with Drizzle, dnd-kit, Resend, Vercel Blob. Needs Node 22 or later.

## Set up

### 1. Install

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local` as you go through the next steps.

### 2. Clerk

1. In the [Clerk Dashboard](https://dashboard.clerk.com), create an application and choose how people sign in, such as email and Google.
2. Open **Organization settings**, select **Enable Organizations**, choose **Membership required**, and select **Enable**. Everyone then joins or creates a team right after signing in.
3. Check **Membership limit** on the same page. The default is 5 people per team. Without Clerk's B2B Authentication add-on, the most you can set is 20.
4. If only you should create teams, turn off **Allow user-created organizations**, then create the team yourself under **Organizations**.
5. Open **API keys** and copy the publishable key into `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and the secret key into `CLERK_SECRET_KEY`.

Invite teammates from inside the app: open the team menu at the top of the sidebar, then **Manage** and **Members**.

The **Team** page in the sidebar lists everyone in the team. Admins also see who hasn't accepted their invite there, and **Send reminder now** emails that person again. The same reminders are under **Manage**, then **Pending invites**, except for invites that have expired. Clerk can't resend an invite, so this cancels the old one and emails a new one, valid for 30 days. The earlier link stops working, and the new one opens this app at `APP_URL`.

### 3. Database

Create a PostgreSQL database with either provider, and copy two connection strings:

| | `DATABASE_URL` (used by the app) | `DATABASE_URL_UNPOOLED` (used by migrations) |
| --- | --- | --- |
| Neon | Pooled connection, host contains `-pooler` | Direct connection |
| Supabase | Transaction pooler, port 6543 | Session pooler, port 5432 |

Create the tables:

```bash
npm run db:migrate
```

On Supabase, also turn off the **Data API** in the project's Data API settings. This app never uses it, and it could otherwise expose these tables to anyone who has the project's public key.

### 4. Resend

1. In [Resend](https://resend.com/domains), open **Domains**, select **Add Domain**, and enter a domain or subdomain you own, such as `notifications.example.com`.
2. Open the **Records** tab and add each DNS record at your DNS provider, exactly as shown. Verification often takes about 15 minutes and can take up to 72 hours.
3. Open **API Keys**, create a key with **Sending access**, and copy it into `RESEND_API_KEY`.
4. Set `EMAIL_FROM` to an address on that domain, such as `RightNow Projects <tasks@notifications.example.com>`.

Without these two values the app works but sends no email.

### 5. File storage

Files on tasks are kept in Vercel Blob. Create the store from the Vercel project, so do this after the first deploy:

1. In the project, open **Storage**, select **Create Storage**, choose **Blob**, and select **Continue**.
2. Set the access to **Private**. This can't be changed later, and uploads fail with a public store.
3. Leave the custom prefix empty and select **Create**. Vercel connects the store to the project.
4. Redeploy.

To attach files while running the app on your computer, also select **Add a read-write token env var to this connection**, and copy `BLOB_READ_WRITE_TOKEN` into `.env.local`.

Without a store the app works, but attaching a file shows a message that storage isn't set up.

### 6. Run it

```bash
npm run dev
```

Open http://localhost:3000, sign in and create your team. To add sample projects to it:

```bash
npm run db:seed
```

With more than one team, the script lists them and asks you to pick one: `npm run db:seed -- --org org_...`. It only adds rows, and skips a team that already has projects unless you pass `--force`.

## Deploy to Vercel

1. In Vercel, select **Add New**, then **Project**, and import this repository. The build settings come from `vercel.json`, so leave the defaults.
2. Under **Environment Variables**, add these for **Production** and **Preview**:

   | Name | Value |
   | --- | --- |
   | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | From Clerk, API keys |
   | `CLERK_SECRET_KEY` | From Clerk, API keys |
   | `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | `/sign-in` |
   | `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `/sign-up` |
   | `DATABASE_URL` | The pooled connection string |
   | `DATABASE_URL_UNPOOLED` | The direct connection string, used by migrations. If you leave it out, `DATABASE_URL` is used |
   | `RESEND_API_KEY` | From Resend |
   | `EMAIL_FROM` | Your sender address, without surrounding quotes |
   | `APP_URL` | Your app's address, such as `https://tasks.example.com` |

   If you connect a Neon database from the project's **Storage** tab, Vercel adds both database values. Leave the custom prefix empty, and connect it before the first production deploy.

3. Select **Deploy**. Production deploys apply any new migrations in `drizzle/` before the build. If a migration fails, the deploy stops and the live version stays up.

Preview deploys don't run migrations. If a branch adds one, run `npm run db:migrate` against the preview database yourself. The live version keeps running while a production deploy migrates, so avoid migrations that break it, such as dropping a column it still uses.

Clerk's test keys (`pk_test_`, `sk_test_`) work on a `vercel.app` address, which is enough to try the app. For real use, add your own domain in Vercel, create a **Production** instance in Clerk, add the DNS records it lists, and replace both Clerk keys in Vercel's Production environment with the `pk_live_` and `sk_live_` ones. Clerk doesn't accept a `vercel.app` address for production. Organizations have to be enabled in the production instance too, and test teams don't carry over.

After changing an environment variable, redeploy for it to take effect.

## Who gets notified

| Event | Recipients |
| --- | --- |
| Task assigned | Each person added to the task |
| Status changed | Everyone assigned and the person who created the task |
| Comment added | Everyone assigned, the creator, and everyone who commented before |

The person who made the change is never notified. Each person can turn off emails under **Settings**; notifications in the app stay on. Emails are sent once, right after the change is saved. If Resend fails, the error is in the Vercel logs and the email isn't retried, but the notification in the app is always there.

## Files

Anyone in the team can attach files of up to 100 MB to a task, and open or delete them. The browser sends a file straight to the private store. Opening one goes through `/api/attachments/[id]`, which checks the team first, so a link is no use to anyone outside it. Images, PDFs, plain text, audio and video open in the browser, and everything else downloads.

Deleting a file or its task deletes the stored file too. Uploads that never finished are cleared the next time someone in the team attaches a file, once they are a day old.

## Use it from Claude or ChatGPT

The app has an MCP server at `/mcp` on its public address, such as `https://tasks.example.com/mcp`. A teammate adds that address as a custom connector, signs in with their own app login, and picks the team to connect. The assistant then acts as that person in that team.

It can list projects and team members, find and read tasks, create and update tasks, and add comments. It can't delete anything or open files. Changes notify teammates in the same way as in the app.

To turn it on, register the full address once as an MCP server in the [Clerk Dashboard](https://dashboard.clerk.com), and leave **Allow public clients to connect** on. It has to match `APP_URL` followed by `/mcp` exactly, because sign-ins are only valid for that address. Register it again after changing `APP_URL` or moving to a Clerk production instance.

Clerk checks each token, and the app checks with Clerk on every call that the person is still in the team, so removing someone from the team cuts off their connection too.

## Work on the code

| Command | What it does |
| --- | --- |
| `npm test` | Tests team isolation, MCP tools, files, invite reminders, notifications, emails and board order in an in-memory Postgres |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run db:generate` | Creates a migration after you change `src/db/schema.ts` |

- `src/actions` holds the server actions. Each goes through `runAction`, which checks the session and team and validates the input.
- `src/server/services` holds the queries. Every query is limited to the caller's `orgId`, and the foreign keys include it too.
- `src/server/mcp` holds the MCP tools and their sign-in. They use the same services.
- `src/components/ui` holds the shadcn/ui components.

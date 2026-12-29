// Runs before the build on Vercel (see vercel.json). Applies pending database
// migrations on production deploys only. A failure stops the deploy, so the
// version that is already live stays up.
//
// This uses Drizzle's migrator instead of `drizzle-kit migrate` because
// drizzle-kit doesn't print why a migration failed.
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const environment = process.env.VERCEL_ENV;
// Migrations need a direct (unpooled) connection when the app uses a pooler.
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;

if (environment !== "production") {
  console.log(
    `Skipping database migrations: VERCEL_ENV is ${environment || "not set"}, not production.`,
  );
} else if (!url) {
  console.error(
    "Can't run database migrations: DATABASE_URL is not set for Production. " +
      "Connect the database to this project in Vercel, then redeploy.",
  );
  process.exitCode = 1;
} else {
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    console.log("Database migrations are up to date.");
  } catch (error) {
    console.error("Database migrations failed, so this deploy was stopped.", error);
    process.exitCode = 1;
  } finally {
    await client.end({ timeout: 5 });
  }
}

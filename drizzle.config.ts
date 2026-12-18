import "dotenv/config";
import { defineConfig } from "drizzle-kit";

// Prefer direct unpooled Neon connection for migrations; runtime uses DATABASE_URL.
const migrationDatabaseUrl =
  process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "";

export default defineConfig({
  schema: "./server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: migrationDatabaseUrl
  },
  strict: true,
  verbose: true
});

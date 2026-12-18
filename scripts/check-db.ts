import "dotenv/config";
import { sql } from "drizzle-orm";
import { closeDbPool, db } from "../server/db/client.js";

function sanitizeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "Unknown database connection error.";
  return raw.replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED_DATABASE_URL]");
}

async function checkDatabaseConnection(): Promise<void> {
  try {
    const result = await db.execute<{ connected: number }>(sql`SELECT 1 AS connected`);
    const connected = Number(result.rows[0]?.connected);

    if (connected !== 1) {
      throw new Error("PostgreSQL connectivity query returned an unexpected result.");
    }

    console.log("Database connectivity check succeeded (SELECT 1 AS connected -> 1).");
  } catch (error) {
    console.error(`Database connectivity check failed: ${sanitizeErrorMessage(error)}`);
    process.exitCode = 1;
  } finally {
    await closeDbPool();
  }
}

void checkDatabaseConnection();

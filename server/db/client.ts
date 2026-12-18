import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import * as schema from "./schema.js";

export type PlotForgeDatabase = NodePgDatabase<typeof schema>;

export const DEFAULT_POOL_CONFIG = {
  max: 5,
  min: 0,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  allowExitOnIdle: true
} as const;

let poolInstance: Pool | null = null;
let dbInstance: PlotForgeDatabase | null = null;

function sanitizeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "Unknown database error.";
  return raw.replace(/postgres(?:ql)?:\/\/\S+/gi, "[REDACTED_DATABASE_URL]");
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

export function getDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const rawUrl = (env.DATABASE_URL || "").trim();
  if (!rawUrl) {
    throw new Error(
      "DATABASE_URL environment variable is required before connecting to PostgreSQL."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres:// or postgresql:// protocol.");
  }

  return rawUrl;
}

export function createPoolConfig(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const connectionString = getDatabaseUrl(env);
  const parsed = new URL(connectionString);
  const hasExplicitSslParam =
    parsed.searchParams.has("sslmode") || parsed.searchParams.has("ssl");

  const config: PoolConfig = {
    connectionString,
    max: DEFAULT_POOL_CONFIG.max,
    min: DEFAULT_POOL_CONFIG.min,
    idleTimeoutMillis: DEFAULT_POOL_CONFIG.idleTimeoutMillis,
    connectionTimeoutMillis: DEFAULT_POOL_CONFIG.connectionTimeoutMillis,
    allowExitOnIdle: DEFAULT_POOL_CONFIG.allowExitOnIdle
  };

  if (!hasExplicitSslParam && !isLocalHostname(parsed.hostname)) {
    config.ssl = { rejectUnauthorized: true };
  }

  return config;
}

export function getPool(): Pool {
  if (!poolInstance) {
    const newPool = new Pool(createPoolConfig());
    newPool.on("error", (err) => {
      console.error("PostgreSQL pool error:", sanitizeErrorMessage(err));
    });
    poolInstance = newPool;
  }
  return poolInstance;
}

export function getDb(): PlotForgeDatabase {
  if (!dbInstance) {
    dbInstance = drizzle(getPool(), { schema });
  }
  return dbInstance;
}

export async function closeDbPool(): Promise<void> {
  const activePool = poolInstance;
  poolInstance = null;
  dbInstance = null;
  if (activePool) {
    await activePool.end();
  }
}

export const pool: Pool = new Proxy({} as Pool, {
  get(_target, prop) {
    if (prop === "end") {
      return closeDbPool;
    }
    const instance = getPool();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  }
});

export const db: PlotForgeDatabase = new Proxy({} as PlotForgeDatabase, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  }
});

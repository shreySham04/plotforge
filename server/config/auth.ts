import "dotenv/config";
import crypto from "crypto";

export const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;
export const MIN_PRODUCTION_OWNER_PASSWORD_LENGTH = 12;
export const JWT_EXPIRES_IN = "7d";

const DEV_FALLBACK_GOOGLE_CLIENT_ID =
  "472663517785-h2qpvdok8f6ir0pnpjk85qj3s946m00s.apps.googleusercontent.com";

const DISALLOWED_PRODUCTION_PASSWORDS = new Set([
  "password",
  "password123",
  "admin",
  "admin123",
  "changeme",
  "123456",
  "12345678",
  "plotforge"
]);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isProductionEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.NODE_ENV || "").trim().toLowerCase() === "production";
}

export function getOwnerEmail(env: NodeJS.ProcessEnv = process.env): string {
  return (env.OWNER_EMAIL || "").trim().toLowerCase();
}

export function getAllowedGoogleClientIds(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = [
    ...(env.GOOGLE_CLIENT_IDS || "").split(","),
    env.GOOGLE_CLIENT_ID || "",
    env.VITE_GOOGLE_CLIENT_ID || ""
  ]
    .map((id) => id.trim())
    .filter(Boolean);

  if (configured.length > 0) {
    return Array.from(new Set(configured));
  }

  // Never fall back to a hardcoded Google OAuth Client ID in production
  if (isProductionEnv(env)) {
    return [];
  }

  return [DEV_FALLBACK_GOOGLE_CLIENT_ID];
}

export interface EmailProviderConfig {
  provider: "resend" | "sendgrid" | "webhook";
  from: string;
  endpoint?: string;
}

export function getEmailProviderConfig(env: NodeJS.ProcessEnv = process.env): EmailProviderConfig | null {
  const from = (env.EMAIL_FROM || "").trim();
  const resendApiKey = (env.RESEND_API_KEY || "").trim();
  const sendgridApiKey = (env.SENDGRID_API_KEY || "").trim();
  const webhookUrl = (env.EMAIL_WEBHOOK_URL || "").trim();

  if (resendApiKey && from) {
    return { provider: "resend", from };
  }
  if (sendgridApiKey && from) {
    return { provider: "sendgrid", from };
  }
  if (webhookUrl && from) {
    return { provider: "webhook", from, endpoint: webhookUrl };
  }

  return null;
}

export function isEmailProviderConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getEmailProviderConfig(env) !== null;
}

export function validateOwnerPasswordForProduction(password: string): void {
  const trimmed = password.trim();
  if (trimmed.length < MIN_PRODUCTION_OWNER_PASSWORD_LENGTH) {
    throw new Error(
      `OWNER_PASSWORD must be at least ${MIN_PRODUCTION_OWNER_PASSWORD_LENGTH} characters in production.`
    );
  }
  if (DISALLOWED_PRODUCTION_PASSWORDS.has(trimmed.toLowerCase())) {
    throw new Error("OWNER_PASSWORD cannot use a common or default password in production.");
  }
}

export function validateProductionAuthConfig(env: NodeJS.ProcessEnv = process.env): void {
  if (!isProductionEnv(env)) {
    return;
  }

  const jwtSecret = (env.JWT_SECRET || "").trim();
  if (!jwtSecret) {
    console.error("FATAL: JWT_SECRET environment variable is missing in production mode.");
    throw new Error("JWT_SECRET environment variable is required in production.");
  }

  if (jwtSecret.length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
    console.error(
      `FATAL: JWT_SECRET must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters in production mode.`
    );
    throw new Error(
      `JWT_SECRET must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters in production.`
    );
  }

  const ownerEmail = getOwnerEmail(env);
  const ownerPassword = (env.OWNER_PASSWORD || "").trim();

  if (ownerPassword && !ownerEmail) {
    throw new Error("OWNER_EMAIL must be configured when OWNER_PASSWORD is set in production.");
  }

  if (ownerEmail && !EMAIL_PATTERN.test(ownerEmail)) {
    throw new Error("OWNER_EMAIL must be a valid email address in production.");
  }

  if (ownerPassword) {
    validateOwnerPasswordForProduction(ownerPassword);
  }
}

export function resolveJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env.JWT_SECRET || "").trim();

  if (isProductionEnv(env)) {
    validateProductionAuthConfig(env);
    return configured;
  }

  if (configured) {
    return configured;
  }

  // Generate an unpredictable 256-bit secret for local development runtime only
  const generated = crypto.randomBytes(32).toString("hex");
  console.warn("Notice: JWT_SECRET was not defined in .env. Generated a secure runtime key for this session.");
  return generated;
}

// Validate production authentication configuration on startup
validateProductionAuthConfig(process.env);

export const JWT_SECRET = resolveJwtSecret(process.env);

// Configurable Owner email via environment variable (never hardcoded in repository)
export const OWNER_EMAIL = getOwnerEmail(process.env);

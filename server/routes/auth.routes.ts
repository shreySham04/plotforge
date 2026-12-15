import { Router, Request, Response } from "express";
import axios from "axios";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { users, nextUserId, queuePersistence, passwordResetTokens } from "../data/store.js";
import {
  JWT_SECRET,
  JWT_EXPIRES_IN,
  getOwnerEmail,
  getAllowedGoogleClientIds,
  getEmailProviderConfig,
  isProductionEnv
} from "../config/auth.js";
import { requireAuth, isOwner } from "../middleware/auth.js";
import { verifyGoogleToken } from "../services/googleAuthService.js";
import { User } from "../types/index.js";

export const authRouter = Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

export interface PasswordResetEmailPayload {
  to: string;
  username: string;
  resetUrl: string;
  expiresInMinutes: number;
}

export type PasswordResetEmailSender = (payload: PasswordResetEmailPayload) => Promise<void>;

let customPasswordResetEmailSender: PasswordResetEmailSender | null = null;

export function setPasswordResetEmailSender(sender: PasswordResetEmailSender | null) {
  customPasswordResetEmailSender = sender;
}

export function resetPasswordResetEmailSender() {
  customPasswordResetEmailSender = null;
}

function isSafeProfileImageUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/")) return true;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function resolvePasswordResetEmailSender(): PasswordResetEmailSender | null {
  if (customPasswordResetEmailSender) {
    return customPasswordResetEmailSender;
  }

  const providerConfig = getEmailProviderConfig(process.env);
  if (!providerConfig) {
    return null;
  }

  return async (payload: PasswordResetEmailPayload) => {
    const subject = "Reset your PlotForge password";
    const textBody = `Hello ${payload.username},\n\nUse the link below to reset your PlotForge password (valid for ${payload.expiresInMinutes} minutes):\n\n${payload.resetUrl}\n\nIf you did not request this reset, you can safely ignore this email.`;

    if (providerConfig.provider === "resend") {
      const apiKey = (process.env.RESEND_API_KEY || "").trim();
      await axios.post(
        "https://api.resend.com/emails",
        {
          from: providerConfig.from,
          to: [payload.to],
          subject,
          text: textBody
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
          },
          timeout: 10000
        }
      );
      return;
    }

    if (providerConfig.provider === "sendgrid") {
      const apiKey = (process.env.SENDGRID_API_KEY || "").trim();
      await axios.post(
        "https://api.sendgrid.com/v3/mail/send",
        {
          personalizations: [{ to: [{ email: payload.to }] }],
          from: { email: providerConfig.from },
          subject,
          content: [{ type: "text/plain", value: textBody }]
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
          },
          timeout: 10000
        }
      );
      return;
    }

    if (providerConfig.provider === "webhook" && providerConfig.endpoint) {
      const parsedEndpoint = new URL(providerConfig.endpoint);
      const allowedScheme = isProductionEnv(process.env)
        ? parsedEndpoint.protocol === "https:"
        : parsedEndpoint.protocol === "https:" || parsedEndpoint.protocol === "http:";
      if (!allowedScheme) {
        throw new Error("Configured EMAIL_WEBHOOK_URL uses an unsupported protocol.");
      }

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const webhookToken = (process.env.EMAIL_WEBHOOK_TOKEN || "").trim();
      if (webhookToken) {
        headers.Authorization = `Bearer ${webhookToken}`;
      }

      await axios.post(
        parsedEndpoint.toString(),
        {
          from: providerConfig.from,
          to: payload.to,
          subject,
          text: textBody,
          resetUrl: payload.resetUrl,
          expiresInMinutes: payload.expiresInMinutes
        },
        { headers, timeout: 10000 }
      );
    }
  };
}

function buildResetBaseUrl(req: Request): string {
  const configuredAppUrl = (process.env.APP_URL || process.env.PUBLIC_APP_URL || "").trim();
  if (configuredAppUrl) {
    return configuredAppUrl.replace(/\/+$/, "");
  }
  const host = req.get("x-forwarded-host") || req.get("host") || "localhost:3000";
  const protocol = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
  return `${protocol}://${host}`;
}

function purgeResetTokens(userIdToClear?: number) {
  const now = Date.now();
  for (const [hash, record] of passwordResetTokens.entries()) {
    if (record.expiresAt <= now || (userIdToClear !== undefined && record.userId === userIdToClear)) {
      passwordResetTokens.delete(hash);
    }
  }
}

// ==========================================
// 1. REGISTRATION (Role Escalation Protected)
// ==========================================
authRouter.post("/register", (req: Request, res: Response) => {
  const { username, email, password } = req.body || {};

  if (typeof username !== "string" || typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "Username, email, and password are required." });
  }

  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (!cleanUsername || !cleanEmail || !password) {
    return res.status(400).json({ message: "Username, email, and password are required." });
  }

  if (!EMAIL_PATTERN.test(cleanEmail)) {
    return res.status(400).json({ message: "Please provide a valid email address." });
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be ${MAX_PASSWORD_LENGTH} characters or less.` });
  }

  const existing = users.find(
    u => u.username.toLowerCase() === cleanUsername.toLowerCase() || (u.email && u.email.toLowerCase() === cleanEmail)
  );
  if (existing) {
    return res.status(400).json({ message: "An account with this email or username already exists. Please log in." });
  }

  // Privilege Escalation Defense: Platform Owner role CANNOT be claimed through public registration.
  // The owner account is provisioned exclusively through bootstrapOwnerFromEnv().
  const ownerEmail = getOwnerEmail(process.env);
  if (ownerEmail && cleanEmail === ownerEmail) {
    return res.status(403).json({
      message: "Forbidden: The platform owner email is reserved. Please log in with existing credentials."
    });
  }

  // Always enforce least-privilege WRITER role regardless of any client-supplied role or isOwner fields
  const assignedRole: User["role"] = "WRITER";

  const newUser: User = {
    id: nextUserId(),
    username: cleanUsername,
    email: cleanEmail,
    passwordHash: bcrypt.hashSync(password, 10),
    role: assignedRole,
    bio: "Plotforge creative author",
    profileImage: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(cleanUsername)}`,
    createdAt: new Date().toISOString()
  };

  users.push(newUser);
  queuePersistence();

  const token = jwt.sign(
    { id: newUser.id, username: newUser.username, email: newUser.email, role: newUser.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );

  res.status(201).json({
    token,
    userId: newUser.id,
    username: newUser.username,
    email: newUser.email,
    role: newUser.role,
    isOwner: false,
    profileImage: newUser.profileImage
  });
});

// ==========================================
// 2. LOGIN (Empty Password Bypass Protected)
// ==========================================
authRouter.post("/login", (req: Request, res: Response) => {
  const { username, email, password } = req.body || {};
  const rawIdentifier = typeof username === "string" ? username : typeof email === "string" ? email : "";
  const loginName = rawIdentifier.trim().toLowerCase();

  if (!loginName || typeof password !== "string" || !password) {
    return res.status(400).json({ message: "Username or email and password are required." });
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    return res.status(401).json({ message: "Invalid credentials." });
  }

  const user = users.find(
    u => u.username.toLowerCase() === loginName || (u.email && u.email.toLowerCase() === loginName)
  );

  if (!user) {
    return res.status(401).json({ message: "Invalid credentials." });
  }

  // Security: Never bypass password check if user has no password hash (e.g. Google-only account)
  if (!user.passwordHash) {
    return res.status(401).json({
      message: "This account was registered via Google Sign-In. Please sign in with Google or reset your password."
    });
  }

  const isPasswordValid = bcrypt.compareSync(password, user.passwordHash);
  if (!isPasswordValid) {
    return res.status(401).json({ message: "Invalid credentials." });
  }

  const isOwnerUser = user.role === "OWNER" || user.role === "ADMIN";

  const token = jwt.sign(
    { id: user.id, username: user.username, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );

  res.json({
    token,
    userId: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    isOwner: isOwnerUser,
    profileImage: user.profileImage
  });
});

// ==========================================
// 3. GOOGLE AUTHENTICATION CONFIG & VERIFICATION
// ==========================================
authRouter.get("/google/url", (req: Request, res: Response) => {
  const allowedClientIds = getAllowedGoogleClientIds(process.env);
  const clientId = allowedClientIds[0];

  if (!clientId) {
    return res.status(503).json({
      error: "GOOGLE_AUTH_NOT_CONFIGURED",
      message: "Google Sign-In is not configured on this server."
    });
  }

  const host = req.get("x-forwarded-host") || req.get("host") || "localhost:3000";
  const protocol = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
  const redirectUri = `${protocol}://${host}/auth/google/callback`;
  const nonce = crypto.randomBytes(16).toString("hex");

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=token%20id_token&scope=openid%20email%20profile&prompt=select_account&nonce=${encodeURIComponent(nonce)}`;

  res.json({
    clientId,
    redirectUri,
    authUrl
  });
});

authRouter.post("/google", async (req: Request, res: Response) => {
  const { credential, googleToken } = req.body || {};

  // Security Hardening: Token MUST be supplied and cryptographically verified
  const tokenToVerify = (typeof credential === "string" && credential.trim())
    ? credential.trim()
    : (typeof googleToken === "string" && googleToken.trim())
      ? googleToken.trim()
      : null;

  if (!tokenToVerify) {
    return res.status(401).json({
      message: "A valid Google credential ID token is required. Authentication rejected."
    });
  }

  const verified = await verifyGoogleToken(tokenToVerify);
  if (!verified || !verified.email) {
    return res.status(401).json({
      message: "Google credential verification failed. The provided token is invalid, expired, or unverified."
    });
  }

  // Identity is STRICTLY extracted from the verified Google cryptographic payload
  const verifiedEmail = verified.email.toLowerCase().trim();
  const verifiedName = verified.name || "";
  const verifiedPicture = verified.picture;

  const ownerEmail = getOwnerEmail(process.env);
  const isConfiguredOwner = Boolean(ownerEmail) && verifiedEmail === ownerEmail;
  let user = users.find(u => u.email && u.email.toLowerCase() === verifiedEmail);

  if (!user) {
    const baseUsername = (verifiedName || verifiedEmail.split("@")[0]).toLowerCase().replace(/[^a-z0-9_]/g, "") || "author";
    let finalUsername = baseUsername;
    let count = 1;
    while (users.some(u => u.username.toLowerCase() === finalUsername.toLowerCase())) {
      finalUsername = `${baseUsername}${count++}`;
    }

    user = {
      id: nextUserId(),
      username: finalUsername,
      email: verifiedEmail,
      passwordHash: "",
      role: isConfiguredOwner ? "OWNER" : "WRITER",
      bio: isConfiguredOwner ? "Platform Owner & Super Administrator" : "Plotforge author (Google Authenticated)",
      profileImage: verifiedPicture || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(finalUsername)}`,
      googleAuth: true,
      createdAt: new Date().toISOString()
    };
    users.push(user);
    queuePersistence();
  } else {
    if (isConfiguredOwner && user.role !== "OWNER") {
      user.role = "OWNER";
      queuePersistence();
    }
  }

  const isOwnerUser = user.role === "OWNER" || user.role === "ADMIN";

  const token = jwt.sign(
    { id: user.id, username: user.username, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );

  res.json({
    token,
    userId: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    isOwner: isOwnerUser,
    profileImage: user.profileImage
  });
});

// ==========================================
// 4. CURRENT USER PROFILE
// ==========================================
authRouter.get("/me", requireAuth, (req: Request, res: Response) => {
  const authUser = req.user!;
  const user = users.find(u => u.id === authUser.id);
  if (!user) {
    return res.status(404).json({ message: "User record not found." });
  }

  const isOwnerUser = isOwner(authUser);

  res.json({
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    isOwner: isOwnerUser,
    bio: user.bio,
    theme: user.theme || "dark",
    themePreset: user.themePreset || "cyber-amber",
    colorAccent: user.colorAccent || "#f59e0b",
    profileImage: user.profileImage,
    aiPersona: user.aiPersona || "screenplay_editor"
  });
});

authRouter.put("/me", requireAuth, (req: Request, res: Response) => {
  const authUser = req.user!;
  const { username, email, bio, profileImage, theme, themePreset, colorAccent, aiPersona } = req.body || {};

  const user = users.find(u => u.id === authUser.id);
  if (!user) {
    return res.status(404).json({ message: "User not found." });
  }

  // Security: Prevent username collisions with existing accounts
  if (typeof username === "string") {
    const cleanUsername = username.trim();
    if (cleanUsername && cleanUsername.toLowerCase() !== user.username.toLowerCase()) {
      const usernameExists = users.some(
        u => u.id !== user.id && u.username.toLowerCase() === cleanUsername.toLowerCase()
      );
      if (usernameExists) {
        return res.status(400).json({ message: "This username is already taken by another account." });
      }
      user.username = cleanUsername;
    }
  }

  // Security: Prevent unauthorized email reassignment & privilege escalation
  if (typeof email === "string" && EMAIL_PATTERN.test(email.trim())) {
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail !== user.email.toLowerCase()) {
      const ownerEmail = getOwnerEmail(process.env);
      // 1. Prevent standard users from setting their email to the reserved owner email
      if (ownerEmail && cleanEmail === ownerEmail && user.role !== "OWNER") {
        return res.status(403).json({
          message: "Forbidden: The platform owner email is reserved and cannot be assigned to standard accounts."
        });
      }

      // 2. Prevent colliding with any existing account email
      const emailExists = users.some(
        u => u.id !== user.id && u.email && u.email.toLowerCase() === cleanEmail
      );
      if (emailExists) {
        return res.status(400).json({
          message: "This email address is already registered to another account."
        });
      }

      user.email = cleanEmail;
    }
  }

  if (profileImage !== undefined) {
    if (typeof profileImage !== "string" || !isSafeProfileImageUrl(profileImage)) {
      return res.status(400).json({ message: "Invalid profile image URL." });
    }
    user.profileImage = profileImage.trim();
  }

  // Explicitly ignore any role or isOwner modification from client body - user.role is immutable
  if (typeof bio === "string") user.bio = bio;
  if (typeof theme === "string" && theme) user.theme = theme;
  if (typeof themePreset === "string" && themePreset) user.themePreset = themePreset;
  if (typeof colorAccent === "string" && colorAccent) user.colorAccent = colorAccent;
  if (typeof aiPersona === "string" && aiPersona) user.aiPersona = aiPersona;

  queuePersistence();

  res.json({
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    isOwner: user.role === "OWNER" || user.role === "ADMIN",
    bio: user.bio,
    theme: user.theme,
    themePreset: user.themePreset,
    colorAccent: user.colorAccent,
    profileImage: user.profileImage,
    aiPersona: user.aiPersona
  });
});

// ==========================================
// 5. SECURE PASSWORD RESET (Hashed Single-Use Token + Transactional Email)
// ==========================================
authRouter.post("/forgot-password", async (req: Request, res: Response) => {
  const emailSender = resolvePasswordResetEmailSender();
  if (!emailSender) {
    return res.status(503).json({
      error: "EMAIL_PROVIDER_NOT_CONFIGURED",
      message: "Password reset email delivery is currently unavailable because no transactional email provider is configured."
    });
  }

  const { email } = req.body || {};
  if (typeof email !== "string" || !email.trim()) {
    return res.status(400).json({ message: "Email address is required." });
  }

  const cleanEmail = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(cleanEmail)) {
    return res.status(400).json({ message: "Please provide a valid email address." });
  }

  purgeResetTokens();

  const user = users.find(u => u.email && u.email.toLowerCase() === cleanEmail);

  if (user) {
    // Invalidate any prior unused reset tokens for this account
    purgeResetTokens(user.id);

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = Date.now() + PASSWORD_RESET_TTL_MS;
    passwordResetTokens.set(tokenHash, { userId: user.id, expiresAt });

    const baseUrl = buildResetBaseUrl(req);
    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

    try {
      await emailSender({
        to: user.email,
        username: user.username,
        resetUrl,
        expiresInMinutes: PASSWORD_RESET_TTL_MS / 60000
      });
    } catch {
      // Do not leave a dangling token or claim an email was sent when delivery fails
      passwordResetTokens.delete(tokenHash);
      return res.status(502).json({
        error: "EMAIL_DELIVERY_FAILED",
        message: "Unable to dispatch password reset email at this time. Please try again later."
      });
    }
  }

  // Consistent message to prevent email enumeration; NEVER return raw token through API response or logs
  res.json({
    message: "If an account with this email exists, password reset instructions have been sent to your inbox.",
    expiresInMinutes: PASSWORD_RESET_TTL_MS / 60000
  });
});

authRouter.post("/reset-password", (req: Request, res: Response) => {
  const { token, newPassword, password } = req.body || {};
  const resolvedNewPassword = newPassword !== undefined ? newPassword : password;

  if (typeof token !== "string" || !token.trim() || typeof resolvedNewPassword !== "string" || !resolvedNewPassword) {
    return res.status(400).json({ message: "Reset token and new password are required." });
  }

  if (resolvedNewPassword.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
  }

  if (resolvedNewPassword.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be ${MAX_PASSWORD_LENGTH} characters or less.` });
  }

  const rawToken = token.trim();
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

  const record = passwordResetTokens.get(tokenHash);
  if (!record || Date.now() > record.expiresAt) {
    if (record) passwordResetTokens.delete(tokenHash);
    return res.status(400).json({ message: "Reset token is invalid or has expired. Please request a new one." });
  }

  // Enforce strict single-use by deleting the token before mutating the password
  passwordResetTokens.delete(tokenHash);

  const user = users.find(u => u.id === record.userId);
  if (!user) {
    return res.status(404).json({ message: "User account not found." });
  }

  user.passwordHash = bcrypt.hashSync(resolvedNewPassword, 10);
  queuePersistence();

  res.json({ message: "Password successfully reset. You may now log in with your new password." });
});

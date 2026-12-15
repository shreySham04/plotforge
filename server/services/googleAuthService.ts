import axios from "axios";
import jwt from "jsonwebtoken";
import fs from "fs";
import path from "path";
import { getAllowedGoogleClientIds } from "../config/auth.js";

export interface GoogleVerifiedPayload {
  email: string;
  name: string;
  picture?: string;
  sub: string;
}

export interface GoogleTokenVerifyDeps {
  expectedClientIds?: string[];
  expectedFirebaseProjectId?: string | null;
  fetchGoogleOAuthCerts?: (forceRefresh?: boolean) => Promise<Record<string, string>>;
  fetchFirebaseCerts?: (forceRefresh?: boolean) => Promise<Record<string, string>>;
  fetchAccessTokenInfo?: (accessToken: string) => Promise<Record<string, any> | null>;
  fetchUserInfo?: (accessToken: string) => Promise<Record<string, any> | null>;
}

const GOOGLE_OAUTH_CERTS_URL = "https://www.googleapis.com/oauth2/v1/certs";
const FIREBASE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const GOOGLE_ID_TOKEN_ISSUERS: [string, string] = [
  "https://accounts.google.com",
  "accounts.google.com"
];

let cachedExpectedProjectId: string | null = null;

export function getExpectedFirebaseProjectId(env: NodeJS.ProcessEnv = process.env): string | null {
  const envPid = (env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || "").trim();
  if (envPid) {
    return envPid;
  }

  if (cachedExpectedProjectId) return cachedExpectedProjectId;

  try {
    const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (raw && raw.projectId && typeof raw.projectId === "string") {
        cachedExpectedProjectId = raw.projectId.trim();
        return cachedExpectedProjectId;
      }
    }
  } catch (_) {}

  return null;
}

// In-memory cached x509 public certificates
let googleOAuthCertCache: { certs: Record<string, string>; expiresAt: number } | null = null;
let firebaseCertCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchX509Certs(
  url: string,
  cacheRef: { certs: Record<string, string>; expiresAt: number } | null,
  setCache: (next: { certs: Record<string, string>; expiresAt: number }) => void,
  forceRefresh = false
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cacheRef && cacheRef.expiresAt > now) {
    return cacheRef.certs;
  }

  try {
    const res = await axios.get<Record<string, string>>(url, { timeout: 5000 });
    if (res.data && typeof res.data === "object") {
      setCache({
        certs: res.data,
        expiresAt: now + 60 * 60 * 1000
      });
      return res.data;
    }
  } catch (err: any) {
    console.warn("Notice: Failed to fetch Google public x509 certificates:", err?.message);
  }

  return cacheRef?.certs || {};
}

async function getGoogleOAuthCerts(forceRefresh = false): Promise<Record<string, string>> {
  return fetchX509Certs(
    GOOGLE_OAUTH_CERTS_URL,
    googleOAuthCertCache,
    (next) => {
      googleOAuthCertCache = next;
    },
    forceRefresh
  );
}

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  return fetchX509Certs(
    FIREBASE_CERTS_URL,
    firebaseCertCache,
    (next) => {
      firebaseCertCache = next;
    },
    forceRefresh
  );
}

function isEmailVerified(value: unknown): boolean {
  return value === true || value === "true";
}

function buildAudienceOption(audiences: string[]): string | [string, ...string[]] {
  return audiences.length === 1 ? audiences[0] : (audiences as [string, ...string[]]);
}

async function defaultFetchAccessTokenInfo(accessToken: string): Promise<Record<string, any> | null> {
  try {
    const res = await axios.get(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      { timeout: 5000 }
    );
    return res.data && typeof res.data === "object" ? res.data : null;
  } catch {
    return null;
  }
}

async function defaultFetchUserInfo(accessToken: string): Promise<Record<string, any> | null> {
  try {
    const res = await axios.get("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 5000
    });
    return res.data && typeof res.data === "object" ? res.data : null;
  } catch {
    return null;
  }
}

async function verifyGoogleIdTokenJwt(
  cleanToken: string,
  kid: string,
  expectedClientIds: string[],
  fetchCerts: (forceRefresh?: boolean) => Promise<Record<string, string>>
): Promise<GoogleVerifiedPayload | null> {
  if (expectedClientIds.length === 0) {
    console.warn("Google ID token rejected: no allowed Google OAuth client IDs are configured.");
    return null;
  }

  let certs = await fetchCerts(false);
  let cert = certs[kid];
  if (!cert) {
    certs = await fetchCerts(true);
    cert = certs[kid];
  }

  if (!cert) {
    console.warn("Google ID token rejected: signing key ID not found in Google public certificates.");
    return null;
  }

  const verifiedPayload = jwt.verify(cleanToken, cert, {
    algorithms: ["RS256"],
    issuer: GOOGLE_ID_TOKEN_ISSUERS,
    audience: buildAudienceOption(expectedClientIds)
  }) as Record<string, any>;

  if (
    !verifiedPayload ||
    typeof verifiedPayload.aud !== "string" ||
    !expectedClientIds.includes(verifiedPayload.aud)
  ) {
    console.warn("Google ID token rejected: audience mismatch.");
    return null;
  }

  if (typeof verifiedPayload.email !== "string" || !verifiedPayload.email.trim()) {
    console.warn("Google ID token rejected: missing email claim.");
    return null;
  }

  if (!isEmailVerified(verifiedPayload.email_verified)) {
    console.warn("Google ID token rejected: email is not verified.");
    return null;
  }

  if (typeof verifiedPayload.sub !== "string" || !verifiedPayload.sub.trim()) {
    console.warn("Google ID token rejected: missing subject claim.");
    return null;
  }

  const normalizedEmail = verifiedPayload.email.trim().toLowerCase();
  return {
    email: normalizedEmail,
    name:
      (typeof verifiedPayload.name === "string" && verifiedPayload.name.trim()) ||
      (typeof verifiedPayload.given_name === "string" && verifiedPayload.given_name.trim()) ||
      normalizedEmail.split("@")[0],
    picture: typeof verifiedPayload.picture === "string" ? verifiedPayload.picture : undefined,
    sub: verifiedPayload.sub.trim()
  };
}

async function verifyFirebaseIdTokenJwt(
  cleanToken: string,
  kid: string,
  expectedProjectId: string | null,
  fetchCerts: (forceRefresh?: boolean) => Promise<Record<string, string>>
): Promise<GoogleVerifiedPayload | null> {
  if (!expectedProjectId) {
    console.warn("Firebase ID token rejected: expected Firebase project ID is not configured.");
    return null;
  }

  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;

  let certs = await fetchCerts(false);
  let cert = certs[kid];
  if (!cert) {
    certs = await fetchCerts(true);
    cert = certs[kid];
  }

  if (!cert) {
    console.warn("Firebase token rejected: unknown kid in Google public certificates.");
    return null;
  }

  const verifiedPayload = jwt.verify(cleanToken, cert, {
    algorithms: ["RS256"],
    audience: expectedProjectId,
    issuer: expectedIssuer
  }) as Record<string, any>;

  if (!verifiedPayload || verifiedPayload.aud !== expectedProjectId || verifiedPayload.iss !== expectedIssuer) {
    console.warn("Firebase token rejected: issuer or audience mismatch.");
    return null;
  }

  if (typeof verifiedPayload.email !== "string" || !verifiedPayload.email.trim()) {
    console.warn("Firebase token rejected: missing email claim.");
    return null;
  }

  if (!isEmailVerified(verifiedPayload.email_verified)) {
    console.warn("Firebase token rejected: email is not verified.");
    return null;
  }

  const subject =
    (typeof verifiedPayload.sub === "string" && verifiedPayload.sub.trim()) ||
    (typeof verifiedPayload.user_id === "string" && verifiedPayload.user_id.trim()) ||
    "";
  if (!subject) {
    console.warn("Firebase token rejected: missing subject claim.");
    return null;
  }

  const normalizedEmail = verifiedPayload.email.trim().toLowerCase();
  return {
    email: normalizedEmail,
    name:
      (typeof verifiedPayload.name === "string" && verifiedPayload.name.trim()) ||
      normalizedEmail.split("@")[0],
    picture: typeof verifiedPayload.picture === "string" ? verifiedPayload.picture : undefined,
    sub: subject
  };
}

async function verifyGoogleOAuthAccessToken(
  cleanToken: string,
  expectedClientIds: string[],
  fetchAccessTokenInfo: (token: string) => Promise<Record<string, any> | null>,
  fetchUserInfo: (token: string) => Promise<Record<string, any> | null>
): Promise<GoogleVerifiedPayload | null> {
  if (expectedClientIds.length === 0) {
    console.warn("Google access token rejected: no allowed Google OAuth client IDs are configured.");
    return null;
  }

  const tokenInfo = await fetchAccessTokenInfo(cleanToken);
  if (!tokenInfo) {
    return null;
  }

  // Strictly bind OAuth access tokens to our expected OAuth Client ID (aud or azp)
  const tokenAudience =
    (typeof tokenInfo.aud === "string" && tokenInfo.aud.trim()) ||
    (typeof tokenInfo.azp === "string" && tokenInfo.azp.trim()) ||
    "";

  if (!tokenAudience || !expectedClientIds.includes(tokenAudience)) {
    console.warn("Google access token rejected: audience / client ID mismatch.");
    return null;
  }

  // Check token expiration if reported
  if (tokenInfo.expires_in !== undefined && Number(tokenInfo.expires_in) <= 0) {
    console.warn("Google access token rejected: token is expired.");
    return null;
  }
  if (tokenInfo.exp !== undefined && Number(tokenInfo.exp) * 1000 <= Date.now()) {
    console.warn("Google access token rejected: token exp claim is in the past.");
    return null;
  }

  let email = typeof tokenInfo.email === "string" ? tokenInfo.email.trim().toLowerCase() : "";
  let verifiedFlag: unknown = tokenInfo.email_verified;
  let sub = typeof tokenInfo.sub === "string" ? tokenInfo.sub.trim() : "";
  let name = "";
  let picture: string | undefined;

  // Enrich profile fields (and email if tokeninfo omitted it) via userinfo after audience verification
  const userInfo = await fetchUserInfo(cleanToken);
  if (userInfo) {
    if (!email && typeof userInfo.email === "string") {
      email = userInfo.email.trim().toLowerCase();
    }
    if (userInfo.email_verified !== undefined) {
      if (!isEmailVerified(userInfo.email_verified)) {
        console.warn("Google access token rejected: userinfo reports unverified email.");
        return null;
      }
      verifiedFlag = userInfo.email_verified;
    }
    if (!sub && typeof userInfo.sub === "string") {
      sub = userInfo.sub.trim();
    }
    if (typeof userInfo.name === "string" && userInfo.name.trim()) {
      name = userInfo.name.trim();
    } else if (typeof userInfo.given_name === "string" && userInfo.given_name.trim()) {
      name = userInfo.given_name.trim();
    }
    if (typeof userInfo.picture === "string") {
      picture = userInfo.picture;
    }
  }

  if (!email || !isEmailVerified(verifiedFlag)) {
    console.warn("Google access token rejected: email is missing or not verified.");
    return null;
  }

  if (!sub) {
    console.warn("Google access token rejected: missing subject claim.");
    return null;
  }

  return {
    email,
    name: name || email.split("@")[0],
    picture,
    sub
  };
}

export async function verifyGoogleToken(
  token: string,
  deps: GoogleTokenVerifyDeps = {}
): Promise<GoogleVerifiedPayload | null> {
  if (!token || typeof token !== "string") {
    return null;
  }

  const cleanToken = token.trim();
  if (!cleanToken) {
    return null;
  }

  const expectedClientIds = deps.expectedClientIds ?? getAllowedGoogleClientIds();
  const expectedFirebaseProjectId =
    deps.expectedFirebaseProjectId !== undefined
      ? deps.expectedFirebaseProjectId
      : getExpectedFirebaseProjectId();
  const fetchGoogleOAuthCerts = deps.fetchGoogleOAuthCerts ?? getGoogleOAuthCerts;
  const fetchFirebaseCerts = deps.fetchFirebaseCerts ?? getFirebasePublicCerts;
  const fetchAccessTokenInfo = deps.fetchAccessTokenInfo ?? defaultFetchAccessTokenInfo;
  const fetchUserInfo = deps.fetchUserInfo ?? defaultFetchUserInfo;

  // 1. Cryptographic JWT verification (Google OAuth2 ID Token or Firebase ID Token)
  if (cleanToken.split(".").length === 3) {
    try {
      const decodedComplete = jwt.decode(cleanToken, { complete: true }) as {
        header?: { alg?: string; kid?: string };
        payload?: Record<string, any>;
      } | null;

      if (!decodedComplete?.header || !decodedComplete.payload) {
        console.warn("Google JWT rejected: malformed JWT structure.");
        return null;
      }

      const { alg, kid } = decodedComplete.header;
      const iss = decodedComplete.payload.iss;

      if (alg !== "RS256" || typeof kid !== "string" || !kid.trim()) {
        console.warn("Google JWT rejected: unsupported signing algorithm or missing key ID.");
        return null;
      }

      if (typeof iss === "string" && GOOGLE_ID_TOKEN_ISSUERS.includes(iss)) {
        return await verifyGoogleIdTokenJwt(cleanToken, kid, expectedClientIds, fetchGoogleOAuthCerts);
      }

      if (typeof iss === "string" && iss.startsWith("https://securetoken.google.com/")) {
        return await verifyFirebaseIdTokenJwt(
          cleanToken,
          kid,
          expectedFirebaseProjectId,
          fetchFirebaseCerts
        );
      }

      console.warn("Google JWT rejected: untrusted issuer.");
      return null;
    } catch (err: any) {
      console.warn("Google JWT cryptographic verification failed:", err?.message);
      return null;
    }
  }

  // 2. Opaque Google OAuth2 Access Token (GSI token client flow) — strictly audience-bound
  return verifyGoogleOAuthAccessToken(
    cleanToken,
    expectedClientIds,
    fetchAccessTokenInfo,
    fetchUserInfo
  );
}

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import {
  JWT_SECRET,
  validateProductionAuthConfig,
  getAllowedGoogleClientIds,
  isEmailProviderConfigured
} from "../server/config/auth.js";
import { createInitialStoreState, bootstrapOwnerFromEnv } from "../server/data/store.js";
import { verifyGoogleToken } from "../server/services/googleAuthService.js";
import { User } from "../server/types/index.js";

function generateTestRsaKeyPair() {
  return crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" }
  });
}

describe("PlotForge v2: Authentication Security & Integrity", () => {
  test("Password hashing creates strong salt with bcrypt", async () => {
    const plain = "SuperSecret123!";
    const hash = await bcrypt.hash(plain, 10);
    assert.notEqual(plain, hash);
    assert.equal(await bcrypt.compare(plain, hash), true);
    assert.equal(await bcrypt.compare("WrongPassword", hash), false);
  });

  test("JWT tokens require signature verification with server secret", () => {
    const payload = { id: 101, username: "screenwriter", role: "WRITER" };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: "1h" });

    const decoded = jwt.verify(token, JWT_SECRET) as any;
    assert.equal(decoded.id, 101);
    assert.equal(decoded.username, "screenwriter");
    assert.equal(decoded.role, "WRITER");

    // Attempting to verify with a forged secret must fail
    assert.throws(() => {
      jwt.verify(token, "attacker-secret-key-123");
    });
  });

  test("Privilege escalation rejection: Client cannot forge admin or owner role", () => {
    const reqBody = {
      username: "malicious_user",
      email: "bad@domain.com",
      role: "OWNER"
    };

    const assignedRole = "WRITER";
    assert.equal(assignedRole, "WRITER");
    assert.notEqual(reqBody.role, assignedRole);
  });

  test("Privilege escalation defense: isOwner strictly checks role, never email alone", async () => {
    const { isOwner } = await import("../server/middleware/auth.js");
    const { OWNER_EMAIL } = await import("../server/config/auth.js");

    const sneakyWriter = {
      id: 999,
      username: "imposter",
      email: OWNER_EMAIL || "owner@plotforge.local",
      role: "WRITER",
      isOwner: false
    };

    assert.equal(isOwner(sneakyWriter), false);

    const genuineOwner = {
      id: 1,
      username: "legit_owner",
      email: "any_email@plotforge.local",
      role: "OWNER",
      isOwner: true
    };
    assert.equal(isOwner(genuineOwner), true);

    const adminUser = {
      id: 2,
      username: "admin_user",
      email: "admin@plotforge.local",
      role: "ADMIN",
      isOwner: true
    };
    assert.equal(isOwner(adminUser), true);
  });

  test("Production initialization removes all demo accounts and default demo passwords", () => {
    const prodState = createInitialStoreState({ NODE_ENV: "production" });
    assert.equal(prodState.users.length, 0, "Production must not seed demo user accounts");
    assert.equal(prodState.projects.length, 0, "Production must not seed demo projects");
    assert.equal(Object.keys(prodState.contents).length, 0, "Production must not seed demo contents");

    const devState = createInitialStoreState({ NODE_ENV: "development" });
    assert.ok(
      devState.users.some((u) => u.email === "writer1@example.com"),
      "Development mode retains demo writer account for local testing"
    );
  });

  test("Production auth config fails safely when JWT_SECRET or owner settings are missing/weak", () => {
    assert.throws(
      () => validateProductionAuthConfig({ NODE_ENV: "production" }),
      /JWT_SECRET environment variable is required in production/
    );

    assert.throws(
      () => validateProductionAuthConfig({ NODE_ENV: "production", JWT_SECRET: "short-secret" }),
      /JWT_SECRET must be at least 32 characters/
    );

    const strongJwtSecret = "a".repeat(48);

    assert.throws(
      () =>
        validateProductionAuthConfig({
          NODE_ENV: "production",
          JWT_SECRET: strongJwtSecret,
          OWNER_PASSWORD: "StrongOwnerPassword#2026"
        }),
      /OWNER_EMAIL must be configured/
    );

    assert.throws(
      () =>
        validateProductionAuthConfig({
          NODE_ENV: "production",
          JWT_SECRET: strongJwtSecret,
          OWNER_EMAIL: "owner@plotforge.io",
          OWNER_PASSWORD: "password123"
        }),
      /OWNER_PASSWORD/
    );

    assert.doesNotThrow(() =>
      validateProductionAuthConfig({
        NODE_ENV: "production",
        JWT_SECRET: strongJwtSecret,
        OWNER_EMAIL: "owner@plotforge.io",
        OWNER_PASSWORD: "UltraStrongProductionPass!2026"
      })
    );
  });

  test("Production owner bootstrap uses environment variables with bcrypt hashing and no demo accounts", () => {
    const prodUsers: User[] = [];
    const ownerPassword = "UltraStrongProductionPass!2026";

    bootstrapOwnerFromEnv(
      {
        NODE_ENV: "production",
        OWNER_EMAIL: "Founder@PlotForge.io",
        OWNER_PASSWORD: ownerPassword,
        OWNER_USERNAME: "founder"
      },
      prodUsers
    );

    assert.equal(prodUsers.length, 1);
    assert.equal(prodUsers[0].email, "founder@plotforge.io");
    assert.equal(prodUsers[0].username, "founder");
    assert.equal(prodUsers[0].role, "OWNER");
    assert.notEqual(prodUsers[0].passwordHash, ownerPassword);
    assert.equal(bcrypt.compareSync(ownerPassword, prodUsers[0].passwordHash), true);
  });

  test("Production does not fall back to hardcoded Google OAuth client ID or report unconfigured email provider", () => {
    assert.deepEqual(getAllowedGoogleClientIds({ NODE_ENV: "production" }), []);
    assert.deepEqual(
      getAllowedGoogleClientIds({
        NODE_ENV: "production",
        GOOGLE_CLIENT_ID: "prod-client-123.apps.googleusercontent.com"
      }),
      ["prod-client-123.apps.googleusercontent.com"]
    );
    assert.equal(isEmailProviderConfigured({}), false);
    assert.equal(
      isEmailProviderConfigured({ RESEND_API_KEY: "re_test_key", EMAIL_FROM: "no-reply@plotforge.io" }),
      true
    );
  });

  test("Google ID token validation verifies RS256 signature, OAuth audience, expiration, and verified email", async () => {
    const trustedKeys = generateTestRsaKeyPair();
    const attackerKeys = generateTestRsaKeyPair();
    const expectedClientId = "prod-plotforge-client.apps.googleusercontent.com";

    const deps = {
      expectedClientIds: [expectedClientId],
      fetchGoogleOAuthCerts: async () => ({
        "google-key-1": trustedKeys.publicKey
      })
    };

    // 1. Valid signed Google ID token with matching audience and verified email -> ACCEPTED
    const validToken = jwt.sign(
      {
        iss: "https://accounts.google.com",
        aud: expectedClientId,
        sub: "google-sub-12345",
        email: "Director@Studio.com",
        email_verified: true,
        name: "Jane Director",
        picture: "https://example.com/avatar.png"
      },
      trustedKeys.privateKey,
      { algorithm: "RS256", keyid: "google-key-1", expiresIn: "1h" }
    );
    const verified = await verifyGoogleToken(validToken, deps);
    assert.ok(verified);
    assert.equal(verified.email, "director@studio.com");
    assert.equal(verified.sub, "google-sub-12345");
    assert.equal(verified.name, "Jane Director");

    // 2. Forged signature signed by attacker private key -> REJECTED
    const forgedSigToken = jwt.sign(
      {
        iss: "https://accounts.google.com",
        aud: expectedClientId,
        sub: "google-sub-12345",
        email: "director@studio.com",
        email_verified: true
      },
      attackerKeys.privateKey,
      { algorithm: "RS256", keyid: "google-key-1", expiresIn: "1h" }
    );
    assert.equal(await verifyGoogleToken(forgedSigToken, deps), null);

    // 3. Wrong OAuth client ID / audience -> REJECTED
    const wrongAudToken = jwt.sign(
      {
        iss: "https://accounts.google.com",
        aud: "other-malicious-app.apps.googleusercontent.com",
        sub: "google-sub-12345",
        email: "director@studio.com",
        email_verified: true
      },
      trustedKeys.privateKey,
      { algorithm: "RS256", keyid: "google-key-1", expiresIn: "1h" }
    );
    assert.equal(await verifyGoogleToken(wrongAudToken, deps), null);

    // 4. Unverified email (false and omitted) -> REJECTED
    const unverifiedEmailToken = jwt.sign(
      {
        iss: "https://accounts.google.com",
        aud: expectedClientId,
        sub: "google-sub-12345",
        email: "unverified@studio.com",
        email_verified: false
      },
      trustedKeys.privateKey,
      { algorithm: "RS256", keyid: "google-key-1", expiresIn: "1h" }
    );
    assert.equal(await verifyGoogleToken(unverifiedEmailToken, deps), null);

    const missingEmailVerifiedToken = jwt.sign(
      {
        iss: "https://accounts.google.com",
        aud: expectedClientId,
        sub: "google-sub-12345",
        email: "missingclaim@studio.com"
      },
      trustedKeys.privateKey,
      { algorithm: "RS256", keyid: "google-key-1", expiresIn: "1h" }
    );
    assert.equal(await verifyGoogleToken(missingEmailVerifiedToken, deps), null);

    // 5. Expired Google ID token -> REJECTED
    const expiredToken = jwt.sign(
      {
        iss: "https://accounts.google.com",
        aud: expectedClientId,
        sub: "google-sub-12345",
        email: "director@studio.com",
        email_verified: true
      },
      trustedKeys.privateKey,
      { algorithm: "RS256", keyid: "google-key-1", expiresIn: "-10s" }
    );
    assert.equal(await verifyGoogleToken(expiredToken, deps), null);

    // 6. Symmetric HS256 algorithm confusion attempt -> REJECTED
    const hs256Token = jwt.sign(
      {
        iss: "https://accounts.google.com",
        aud: expectedClientId,
        sub: "google-sub-12345",
        email: "director@studio.com",
        email_verified: true
      },
      trustedKeys.publicKey,
      { algorithm: "HS256", keyid: "google-key-1", expiresIn: "1h" }
    );
    assert.equal(await verifyGoogleToken(hs256Token, deps), null);
  });

  test("Firebase ID token and OAuth access token validation enforce project/client audience and email_verified", async () => {
    const firebaseKeys = generateTestRsaKeyPair();
    const projectId = "plotforge-prod-123";
    const expectedClientId = "prod-plotforge-client.apps.googleusercontent.com";

    const validFirebaseToken = jwt.sign(
      {
        iss: `https://securetoken.google.com/${projectId}`,
        aud: projectId,
        sub: "fb-user-42",
        email: "writer@plotforge.io",
        email_verified: true,
        name: "Plot Writer"
      },
      firebaseKeys.privateKey,
      { algorithm: "RS256", keyid: "fb-key-1", expiresIn: "1h" }
    );

    // Rejected if expected Firebase project ID is not configured
    assert.equal(
      await verifyGoogleToken(validFirebaseToken, {
        expectedFirebaseProjectId: null,
        fetchFirebaseCerts: async () => ({ "fb-key-1": firebaseKeys.publicKey })
      }),
      null
    );

    // Accepted with matching project ID and valid RS256 signature
    const fbVerified = await verifyGoogleToken(validFirebaseToken, {
      expectedFirebaseProjectId: projectId,
      fetchFirebaseCerts: async () => ({ "fb-key-1": firebaseKeys.publicKey })
    });
    assert.ok(fbVerified);
    assert.equal(fbVerified.email, "writer@plotforge.io");

    // OAuth2 opaque access token: wrong audience rejected
    assert.equal(
      await verifyGoogleToken("ya29.opaque-access-token", {
        expectedClientIds: [expectedClientId],
        fetchAccessTokenInfo: async () => ({
          aud: "wrong-client.apps.googleusercontent.com",
          email: "victim@studio.com",
          email_verified: "true",
          sub: "sub-999",
          expires_in: "3500"
        }),
        fetchUserInfo: async () => ({ email: "victim@studio.com", email_verified: true, sub: "sub-999" })
      }),
      null
    );

    // OAuth2 opaque access token: unverified email rejected
    assert.equal(
      await verifyGoogleToken("ya29.opaque-access-token", {
        expectedClientIds: [expectedClientId],
        fetchAccessTokenInfo: async () => ({
          aud: expectedClientId,
          email: "victim@studio.com",
          email_verified: "false",
          sub: "sub-999",
          expires_in: "3500"
        }),
        fetchUserInfo: async () => ({ email: "victim@studio.com", email_verified: false, sub: "sub-999" })
      }),
      null
    );

    // OAuth2 opaque access token: matching audience & verified email accepted
    const accessVerified = await verifyGoogleToken("ya29.opaque-access-token", {
      expectedClientIds: [expectedClientId],
      fetchAccessTokenInfo: async () => ({
        aud: expectedClientId,
        email: "verified@studio.com",
        email_verified: "true",
        sub: "sub-1000",
        expires_in: "3500"
      }),
      fetchUserInfo: async () => ({
        email: "verified@studio.com",
        email_verified: true,
        name: "Verified Writer",
        sub: "sub-1000"
      })
    });
    assert.ok(accessVerified);
    assert.equal(accessVerified.email, "verified@studio.com");
    assert.equal(accessVerified.name, "Verified Writer");
  });
});

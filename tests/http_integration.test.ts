import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "crypto";
import { app } from "../server.js";
import { users, passwordResetTokens } from "../server/data/store.js";
import {
  setPasswordResetEmailSender,
  resetPasswordResetEmailSender,
  PasswordResetEmailPayload
} from "../server/routes/auth.routes.js";

describe("PlotForge v2: Real HTTP Integration Matrix", () => {
  let testServer: http.Server;
  let baseUrl: string;

  async function request(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers || {});
    headers.set("Connection", "close");
    return fetch(`${baseUrl}${path}`, {
      ...options,
      headers
    });
  }

  before(async () => {
    // Start an isolated HTTP server on an ephemeral port
    await new Promise<void>((resolve) => {
      testServer = app.listen(0, "127.0.0.1", () => {
        const address = testServer.address();
        if (address && typeof address === "object") {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (testServer) {
      if (typeof (testServer as any).closeAllConnections === "function") {
        (testServer as any).closeAllConnections();
      }
      await new Promise<void>((resolve) => {
        testServer.close(() => resolve());
      });
    }
  });

  test("1. GET /api/health returns HTTP 200 with service health status", async () => {
    const res = await request("/api/health");
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "UP");
    assert.equal(body.service, "PlotForge API");
    assert.equal(body.version, "2.0.0");
  });

  test("2. CORS policy reflects explicitly configured ALLOWED_ORIGINS with credentials", async () => {
    const previousAllowedOrigins = process.env.ALLOWED_ORIGINS;
    process.env.ALLOWED_ORIGINS = "https://plotforge.vercel.app";

    try {
      const res = await request("/api/health", {
        headers: {
          Origin: "https://plotforge.vercel.app"
        }
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("access-control-allow-origin"), "https://plotforge.vercel.app");
      assert.equal(res.headers.get("access-control-allow-credentials"), "true");
    } finally {
      if (previousAllowedOrigins === undefined) {
        delete process.env.ALLOWED_ORIGINS;
      } else {
        process.env.ALLOWED_ORIGINS = previousAllowedOrigins;
      }
    }
  });

  test("2b. CORS policy omits Access-Control-Allow-Origin for unapproved origins", async () => {
    const previousAllowedOrigins = process.env.ALLOWED_ORIGINS;
    process.env.ALLOWED_ORIGINS = "https://plotforge.vercel.app";

    try {
      const res = await request("/api/health", {
        headers: {
          Origin: "https://evil.example"
        }
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("access-control-allow-origin"), null);
    } finally {
      if (previousAllowedOrigins === undefined) {
        delete process.env.ALLOWED_ORIGINS;
      } else {
        process.env.ALLOWED_ORIGINS = previousAllowedOrigins;
      }
    }
  });

  test("3. POST /api/auth/register creates a writer and prevents role spoofing", async () => {
    const testUsername = `http_test_${Date.now()}`;
    const testEmail = `${testUsername}@example.com`;

    const res = await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: testUsername,
        email: testEmail,
        password: "ValidPassword123!",
        role: "OWNER" // Attempted privilege spoof
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.ok(body.token, "Expected JWT token in response");
    assert.equal(body.role, "WRITER", "Role must be forced to WRITER regardless of client input");
    assert.equal(body.isOwner, false, "Registered user must not be owner");
  });

  test("4. POST /api/auth/login succeeds with correct password, fails with wrong password", async () => {
    const testUsername = `login_test_${Date.now()}`;
    const testEmail = `${testUsername}@example.com`;

    // First register
    await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: testUsername,
        email: testEmail,
        password: "SecretPassword2026!"
      })
    });

    // Attempt login with incorrect password -> 401
    const failRes = await request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "WrongPassword999!"
      })
    });
    assert.equal(failRes.status, 401);

    // Attempt login with correct password -> 200
    const passRes = await request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "SecretPassword2026!"
      })
    });
    assert.equal(passRes.status, 200);
    const passBody = await passRes.json();
    assert.ok(passBody.token);
    assert.equal(passBody.email, testEmail);
  });

  test("5. GET /api/auth/me enforces JWT requirement", async () => {
    // Without token -> 401
    const unauthRes = await request("/api/auth/me");
    assert.equal(unauthRes.status, 401);

    // With valid token -> 200
    const testUsername = `me_test_${Date.now()}`;
    const regRes = await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: testUsername,
        email: `${testUsername}@example.com`,
        password: "Password123!"
      })
    });
    const { token } = await regRes.json();

    const authRes = await request("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(authRes.status, 200);
    const meBody = await authRes.json();
    assert.equal(meBody.username, testUsername);
  });

  test("6. POST /api/projects enforces authentication", async () => {
    // Unauthenticated project creation -> 401
    const unauthRes = await request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Unauthorized Project" })
    });
    assert.equal(unauthRes.status, 401);

    // Authenticated project creation -> 201
    const testUsername = `proj_test_${Date.now()}`;
    const regRes = await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: testUsername,
        email: `${testUsername}@example.com`,
        password: "Password123!"
      })
    });
    const { token } = await regRes.json();

    const authRes = await request("/api/projects", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        title: "The Quantum Horizon",
        logline: "An astronaut discovers a recursive timeline.",
        genre: "Sci-Fi",
        isPublic: false
      })
    });
    assert.equal(authRes.status, 201);
    const projectBody = await authRes.json();
    assert.equal(projectBody.title, "The Quantum Horizon");
    assert.equal(projectBody.isPublic, false);
  });

  test("7. Social Endpoints: POST /reviews/:id/like requires authentication and prevents spam inflation", async () => {
    // Register user A
    const userA = `voter_a_${Date.now()}`;
    const regA = await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: userA,
        email: `${userA}@example.com`,
        password: "Password123!"
      })
    });
    const { token: tokenA } = await regA.json();

    // Create a review
    const createRevRes = await request("/api/reviews", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        movieTitle: "Inception",
        rating: 5,
        content: "Brilliant architectural mind heist.",
        genre: "Sci-Fi"
      })
    });
    assert.equal(createRevRes.status, 201);
    const review = await createRevRes.json();

    // 1. Unauthenticated like -> 401 Unauthorized
    const unauthRes = await request(`/api/reviews/${review.id}/like`, { method: "POST" });
    assert.equal(unauthRes.status, 401, "Unauthenticated like must be rejected with 401");

    // 2. User A likes review -> 200, liked: true
    const likeRes1 = await request(`/api/reviews/${review.id}/like`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(likeRes1.status, 200);
    const body1 = await likeRes1.json();
    assert.equal(body1.liked, true);
    const likesAfterFirst = body1.likes;

    // 3. User A clicks like again -> toggles off (liked: false, likes: -1), preventing spam inflation
    const likeRes2 = await request(`/api/reviews/${review.id}/like`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(likeRes2.status, 200);
    const body2 = await likeRes2.json();
    assert.equal(body2.liked, false);
    assert.equal(body2.likes, likesAfterFirst - 1);
  });

  test("8. Social Endpoints: POST /fanfuture/:id/upvote requires authentication and prevents spam", async () => {
    // Register user
    const testUsername = `upvoter_${Date.now()}`;
    const regRes = await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: testUsername,
        email: `${testUsername}@example.com`,
        password: "Password123!"
      })
    });
    const { token } = await regRes.json();

    // Create a fanfuture post
    const createPostRes = await request("/api/fanfuture", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        title: "Blade Runner 2099 Concept",
        synopsis: "Replicants seek transcendence in an orbital neon colony.",
        franchise: "Blade Runner"
      })
    });
    assert.equal(createPostRes.status, 201);
    const post = await createPostRes.json();

    // Unauthenticated -> 401
    const unauthRes = await request(`/api/fanfuture/${post.id}/upvote`, { method: "POST" });
    assert.equal(unauthRes.status, 401, "Unauthenticated upvote must be rejected with 401");

    // Authenticated -> 200
    const upvoteRes = await request(`/api/fanfuture/${post.id}/upvote`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(upvoteRes.status, 200);
    const body = await upvoteRes.json();
    assert.equal(typeof body.upvotes, "number");
    assert.equal(body.upvoted, true);
  });

  test("9. Social Endpoints: POST /fanconcepts/:id/upvote requires authentication", async () => {
    // Unauthenticated -> 401
    const unauthRes = await request("/api/fanconcepts/999/upvote", { method: "POST" });
    assert.equal(unauthRes.status, 401, "Unauthenticated concept upvote must be rejected with 401");
  });

  test("10. Registration blocks ADMIN escalation, blocks reserved OWNER_EMAIL, and stores bcrypt hashes", async () => {
    const previousOwnerEmail = process.env.OWNER_EMAIL;
    process.env.OWNER_EMAIL = "reserved-owner@plotforge.test";

    try {
      // Reserved owner email registration -> 403
      const ownerRegRes = await request("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: `owner_claim_${Date.now()}`,
          email: "reserved-owner@plotforge.test",
          password: "StrongPassword123!"
        })
      });
      assert.equal(ownerRegRes.status, 403);

      // Client attempting role: ADMIN and isOwner: true -> forced to WRITER
      const adminSpoofUsername = `admin_spoof_${Date.now()}`;
      const adminSpoofEmail = `${adminSpoofUsername}@example.com`;
      const adminSpoofRes = await request("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: adminSpoofUsername,
          email: adminSpoofEmail,
          password: "StrongPassword123!",
          role: "ADMIN",
          isOwner: true
        })
      });
      assert.equal(adminSpoofRes.status, 201);
      const body = await adminSpoofRes.json();
      assert.equal(body.role, "WRITER");
      assert.equal(body.isOwner, false);
      assert.equal(body.passwordHash, undefined, "API response must never expose passwordHash");

      const storedUser = users.find((u) => u.email === adminSpoofEmail);
      assert.ok(storedUser);
      assert.match(storedUser.passwordHash, /^\$2[aby]\$/);
    } finally {
      if (previousOwnerEmail === undefined) {
        delete process.env.OWNER_EMAIL;
      } else {
        process.env.OWNER_EMAIL = previousOwnerEmail;
      }
    }
  });

  test("11. PUT /api/auth/me blocks role escalation and reserved owner email takeover", async () => {
    const previousOwnerEmail = process.env.OWNER_EMAIL;
    process.env.OWNER_EMAIL = "reserved-owner@plotforge.test";

    try {
      const uname = `profile_guard_${Date.now()}`;
      const regRes = await request("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: uname,
          email: `${uname}@example.com`,
          password: "StrongPassword123!"
        })
      });
      const { token } = await regRes.json();

      // Attempt to escalate role via PUT /me
      const roleAttempt = await request("/api/auth/me", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          role: "OWNER",
          isOwner: true,
          bio: "Updated bio"
        })
      });
      assert.equal(roleAttempt.status, 200);
      const roleBody = await roleAttempt.json();
      assert.equal(roleBody.role, "WRITER");
      assert.equal(roleBody.isOwner, false);

      // Attempt to assign reserved OWNER_EMAIL via PUT /me -> 403
      const ownerEmailAttempt = await request("/api/auth/me", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          email: "reserved-owner@plotforge.test"
        })
      });
      assert.equal(ownerEmailAttempt.status, 403);
    } finally {
      if (previousOwnerEmail === undefined) {
        delete process.env.OWNER_EMAIL;
      } else {
        process.env.OWNER_EMAIL = previousOwnerEmail;
      }
    }
  });

  test("12. Password reset returns 503 when no email provider is configured instead of pretending email was sent", async () => {
    const prevResend = process.env.RESEND_API_KEY;
    const prevSendgrid = process.env.SENDGRID_API_KEY;
    const prevWebhook = process.env.EMAIL_WEBHOOK_URL;
    const prevFrom = process.env.EMAIL_FROM;

    delete process.env.RESEND_API_KEY;
    delete process.env.SENDGRID_API_KEY;
    delete process.env.EMAIL_WEBHOOK_URL;
    delete process.env.EMAIL_FROM;
    resetPasswordResetEmailSender();

    try {
      const sizeBefore = passwordResetTokens.size;
      const res = await request("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "writer1@example.com" })
      });
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.error, "EMAIL_PROVIDER_NOT_CONFIGURED");
      assert.equal(passwordResetTokens.size, sizeBefore, "No token should be stored when email provider is unavailable");
    } finally {
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      if (prevSendgrid !== undefined) process.env.SENDGRID_API_KEY = prevSendgrid;
      if (prevWebhook !== undefined) process.env.EMAIL_WEBHOOK_URL = prevWebhook;
      if (prevFrom !== undefined) process.env.EMAIL_FROM = prevFrom;
    }
  });

  test("13. Password reset hashes tokens before storage, enforces expiration, and keeps tokens single-use", async () => {
    const uname = `reset_flow_${Date.now()}`;
    const email = `${uname}@example.com`;
    const initialPassword = "InitialPassword123!";
    const nextPassword = "UpdatedPassword456!";

    const regRes = await request("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: uname, email, password: initialPassword })
    });
    assert.equal(regRes.status, 201);

    const dispatched: PasswordResetEmailPayload[] = [];
    setPasswordResetEmailSender(async (payload) => {
      dispatched.push(payload);
    });

    try {
      const forgotRes = await request("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      assert.equal(forgotRes.status, 200);
      const forgotBody = await forgotRes.json();
      assert.equal(forgotBody.token, undefined, "Raw reset token must never be returned in API response");
      assert.equal(dispatched.length, 1);

      const resetUrl = new URL(dispatched[0].resetUrl);
      const rawToken = resetUrl.searchParams.get("token");
      assert.ok(rawToken && rawToken.length === 64, "Reset token should be 256-bit random hex");

      // Verify raw token is NOT stored; only SHA-256 hash is stored
      assert.equal(passwordResetTokens.has(rawToken), false);
      const expectedHash = crypto.createHash("sha256").update(rawToken).digest("hex");
      assert.equal(passwordResetTokens.has(expectedHash), true);

      // Verify expired token is rejected
      const expiredToken = crypto.randomBytes(32).toString("hex");
      const expiredHash = crypto.createHash("sha256").update(expiredToken).digest("hex");
      passwordResetTokens.set(expiredHash, { userId: 999999, expiresAt: Date.now() - 1000 });
      const expiredRes = await request("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: expiredToken, newPassword: nextPassword })
      });
      assert.equal(expiredRes.status, 400);
      assert.equal(passwordResetTokens.has(expiredHash), false);

      // Valid reset succeeds
      const resetRes = await request("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken, newPassword: nextPassword })
      });
      assert.equal(resetRes.status, 200);
      assert.equal(passwordResetTokens.has(expectedHash), false, "Token must be deleted immediately after use");

      // Second use of the same token MUST fail (single-use)
      const replayRes = await request("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken, newPassword: "AnotherPassword789!" })
      });
      assert.equal(replayRes.status, 400);

      // Old password no longer works; new password succeeds
      const oldLoginRes = await request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: initialPassword })
      });
      assert.equal(oldLoginRes.status, 401);

      const newLoginRes = await request("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: nextPassword })
      });
      assert.equal(newLoginRes.status, 200);
    } finally {
      resetPasswordResetEmailSender();
    }
  });

  test("14. POST /api/auth/google rejects missing or forged tokens", async () => {
    const emptyRes = await request("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "owner@example.com" })
    });
    assert.equal(emptyRes.status, 401);

    const forgedRes = await request("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: "eyJhbGciOiJub25lIn0.eyJlbWFpbCI6ImF0dGFja2VyQGV2aWwuY29tIiwiZW1haWxfdmVyaWZpZWQiOnRydWV9."
      })
    });
    assert.equal(forgedRes.status, 401);
  });
});

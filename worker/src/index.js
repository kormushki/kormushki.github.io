import { encryptSecret, decryptSecret } from "./crypto.js";
import { generateBase32Secret, buildOtpauthUrl, verifyTotpCode } from "./totp.js";
import { createToken } from "./session.js";
import { handleLogin, handleMe, handleLogout } from "./auth.js";
import {
  handleCreateFeeder,
  handleListFeeders,
  handleGetFeeder,
  handleFeedFeeder,
  handleAddComment
} from "./feeders.js";
import {
  handleMeStats,
  handleMeFeeders,
  handleMeAchievements
} from "./me.js";

const ALLOWED_ORIGIN = "https://kormushki.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders }
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === "GET" && url.pathname === "/") {
      const r = await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first();
      return json({ status: "ok", userCount: r.count });
    }

    if (request.method === "POST" && url.pathname === "/api/auth/register") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid_json" }, 400);
      }

      const email = (body.email || "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return json({ error: "invalid_email" }, 400);
      }

      const existing = await env.DB
        .prepare("SELECT id FROM users WHERE email = ?")
        .bind(email)
        .first();
      if (existing) return json({ error: "email_exists" }, 409);

      const secret = generateBase32Secret();
      const encrypted = await encryptSecret(secret, env.TOTP_ENCRYPTION_KEY);

      await env.DB
        .prepare(
          "INSERT INTO users (email, totp_secret_encrypted, status) VALUES (?, ?, 'pending')"
        )
        .bind(email, encrypted)
        .run();

      return json(
        {
          otpauth_url: buildOtpauthUrl({ secret, email }),
          secret
        },
        201
      );
    }

    if (request.method === "POST" && url.pathname === "/api/auth/confirm") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid_json" }, 400);
      }

      const email = (body.email || "").trim().toLowerCase();
      const code = (body.code || "").trim();

      if (!email || !/^\d{6}$/.test(code)) {
        return json({ error: "invalid_input" }, 400);
      }

      const user = await env.DB
        .prepare("SELECT id, email, totp_secret_encrypted, status FROM users WHERE email = ?")
        .bind(email)
        .first();

      if (!user) return json({ error: "user_not_found" }, 404);
      if (user.status !== "pending") return json({ error: "already_confirmed" }, 409);

      const secret = await decryptSecret(
        user.totp_secret_encrypted,
        env.TOTP_ENCRYPTION_KEY
      );

      const valid = await verifyTotpCode(secret, code);
      if (!valid) return json({ error: "invalid_code" }, 401);

      await env.DB
        .prepare(
          "UPDATE users SET status = 'active', totp_confirmed_at = datetime('now') WHERE id = ?"
        )
        .bind(user.id)
        .run();

      const token = await createToken(env, { userId: user.id, email: user.email });

      return json({ ok: true, email: user.email, token });
    }

    if (request.method === "POST" && url.pathname === "/api/auth/login") {
      return handleLogin(request, env);
    }

    if (request.method === "POST" && url.pathname === "/api/auth/logout") {
      return handleLogout(request, env);
    }

    if (request.method === "GET" && url.pathname === "/api/auth/me") {
      return handleMe(request, env);
    }

    if (request.method === "GET" && url.pathname === "/api/me/stats") {
      return handleMeStats(request, env);
    }

    if (request.method === "GET" && url.pathname === "/api/me/feeders") {
      return handleMeFeeders(request, env);
    }

    if (request.method === "GET" && url.pathname === "/api/me/achievements") {
      return handleMeAchievements(request, env);
    }

    if (request.method === "POST" && url.pathname === "/api/feeders") {
      return handleCreateFeeder(request, env);
    }

    if (request.method === "GET" && url.pathname === "/api/feeders") {
      return handleListFeeders(request, env);
    }

    const feederMatch = url.pathname.match(/^\/api\/feeders\/(\d+)(\/(feed|comments))?$/);
    if (feederMatch) {
      const feederId = Number(feederMatch[1]);
      const sub = feederMatch[2];

      if (sub === "/feed" && request.method === "POST") {
        return handleFeedFeeder(request, env, feederId);
      }
      if (sub === "/comments" && request.method === "POST") {
        return handleAddComment(request, env, feederId);
      }
      if (!sub && request.method === "GET") {
        return handleGetFeeder(request, env, feederId);
      }
      return json({ error: "method_not_allowed" }, 405);
    }

    return json({ error: "not_found" }, 404);
  }
};

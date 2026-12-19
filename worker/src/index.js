import { encryptSecret } from "./crypto.js";
import { generateBase32Secret, buildOtpauthUrl } from "./totp.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Health check
    if (request.method === "GET" && url.pathname === "/") {
      const r = await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first();
      return json({ status: "ok", userCount: r.count });
    }

    // Регистрация: генерация TOTP-секрета, возврат otpauth:// URL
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
      if (existing) {
        return json({ error: "email_exists" }, 409);
      }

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

    return json({ error: "not_found" }, 404);
  }
};

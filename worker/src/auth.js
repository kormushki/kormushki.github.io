import { decryptSecret } from "./crypto.js";
import { verifyTotpCode } from "./totp.js";
import { createSessionManager } from "./session.js";

const ALLOWED_ORIGIN = "https://kormushki.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders }
  });

export async function requireAuth(request, env) {
  const sessionManager = createSessionManager(env);
  const session = await sessionManager.getSession(request);
  if (!session || !session.userId) return null;

  const user = await env.DB
    .prepare("SELECT id, email, status FROM users WHERE id = ?")
    .bind(session.userId)
    .first();

  if (!user || user.status !== "active") return null;
  return user;
}

export async function handleLogin(request, env) {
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
  if (user.status !== "active") return json({ error: "not_confirmed" }, 403);

  const secret = await decryptSecret(
    user.totp_secret_encrypted,
    env.TOTP_ENCRYPTION_KEY
  );

  const valid = await verifyTotpCode(secret, code);
  if (!valid) return json({ error: "invalid_code" }, 401);

  await env.DB
    .prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")
    .bind(user.id)
    .run();

  const sessionManager = createSessionManager(env);
  const setCookieHeader = await sessionManager.setSession({
    userId: user.id,
    email: user.email
  });

  return new Response(JSON.stringify({ ok: true, email: user.email }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "set-cookie": setCookieHeader,
      ...corsHeaders
    }
  });
}

export async function handleMe(request, env) {
  const user = await requireAuth(request, env);
  if (!user) return json({ error: "unauthorized" }, 401);
  return json({ id: user.id, email: user.email });
}

export async function handleLogout(request, env) {
  const sessionManager = createSessionManager(env);
  const clearCookie = sessionManager.clearSession();

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "set-cookie": clearCookie,
      ...corsHeaders
    }
  });
}

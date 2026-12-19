import { decryptSecret } from "./crypto.js";
import { verifyTotpCode } from "./totp.js";
import { createSessionManager } from "./session.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });

// ---------- Промежуточное ПО: проверка сессии ----------
// Возвращает объект пользователя или null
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

// ---------- Вход: email + код TOTP → новая сессия ----------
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

  if (!user) {
    return json({ error: "user_not_found" }, 404);
  }
  if (user.status !== "active") {
    return json({ error: "not_confirmed" }, 403);
  }

  const secret = await decryptSecret(
    user.totp_secret_encrypted,
    env.TOTP_ENCRYPTION_KEY
  );

  const valid = await verifyTotpCode(secret, code);
  if (!valid) {
    return json({ error: "invalid_code" }, 401);
  }

  // Обновляем время последнего входа
  await env.DB
    .prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")
    .bind(user.id)
    .run();

  // Создаём сессию
  const sessionManager = createSessionManager(env);
  const setCookieHeader = await sessionManager.setSession({
    userId: user.id,
    email: user.email
  });

  return new Response(JSON.stringify({ ok: true, email: user.email }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "set-cookie": setCookieHeader
    }
  });
}

// ---------- Текущий пользователь: GET /api/auth/me ----------
export async function handleMe(request, env) {
  const user = await requireAuth(request, env);
  if (!user) {
    return json({ error: "unauthorized" }, 401);
  }
  return json({ id: user.id, email: user.email });
}

// ---------- POST /api/auth/logout — очистить сессию ----------
export async function handleLogout(request, env) {
  const sessionManager = createSessionManager(env);
  const clearCookie = sessionManager.clearSession();

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "set-cookie": clearCookie
    }
  });
}

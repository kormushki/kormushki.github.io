import { SessionManager } from "edge-session-crypto";

// TTL — 1 год. Пользователь остаётся в системе, пока не выйдет или не очистит cookie.
const ONE_YEAR = 60 * 60 * 24 * 365;

export function createSessionManager(env) {
  return new SessionManager({
    cookieName: "__Secure-session",
    password: env.SESSION_SECRET,
    ttl: ONE_YEAR,
    cookieOptions: {
      sameSite: "None",
      secure: true,
      httpOnly: true,
      path: "/"
    }
  });
}

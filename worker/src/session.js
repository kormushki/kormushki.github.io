import { sealData, unsealData } from "edge-session-crypto";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export async function createToken(env, payload) {
  return await sealData(payload, {
    password: env.SESSION_SECRET,
    ttl: ONE_YEAR_SECONDS
  });
}

export async function verifyToken(env, token) {
  try {
    return await unsealData(token, {
      password: env.SESSION_SECRET,
      ttl: ONE_YEAR_SECONDS
    });
  } catch {
    return null;
  }
}

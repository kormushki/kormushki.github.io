// Токен: base64url(JSON payload) + "." + base64url(AES-GCM ciphertext)
// Ключ — SHA-256 от SESSION_SECRET (32 байта), IV — 12 случайных байт.

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

function base64UrlEncode(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(str) {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(secret) {
  const enc = new TextEncoder().encode(secret);
  const hash = await crypto.subtle.digest("SHA-256", enc);
  return crypto.subtle.importKey(
    "raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]
  );
}

export async function createToken(env, payload) {
  const key = await deriveKey(env.SESSION_SECRET);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ONE_YEAR_SECONDS
  };
  const plaintext = new TextEncoder().encode(JSON.stringify(body));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, plaintext
  );
  return base64UrlEncode(iv) + "." + base64UrlEncode(new Uint8Array(ciphertext));
}

export async function verifyToken(env, token) {
  try {
    const [ivPart, ctPart] = token.split(".");
    if (!ivPart || !ctPart) return null;
    const iv = base64UrlDecode(ivPart);
    const ciphertext = base64UrlDecode(ctPart);
    const key = await deriveKey(env.SESSION_SECRET);
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv }, key, ciphertext
    );
    const payload = JSON.parse(new TextDecoder().decode(plaintext));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

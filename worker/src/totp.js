import { Secret, TOTP } from "@otp-lib/core";

// Генерация Base32-секрета (20 байт = 160 бит, рекомендация RFC 4226)
export function generateBase32Secret() {
  return Secret.create().toBase32();
}

// Сборка otpauth:// URL для QR-кода
export function buildOtpauthUrl({ secret, email, issuer = "Kormushki" }) {
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// Проверка 6-значного кода. window=1 — допускаем отклонение ±1 шаг (30 сек)
export async function verifyTotpCode(secretBase32, code) {
  const secret = Secret.fromBase32(secretBase32);
  const totp = new TOTP({ secret, window: 1 });
  return await totp.verify(code);
}

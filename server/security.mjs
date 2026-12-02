import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { validTelegramId } from "./store.mjs";

export function equal(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const hash = (value) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(left), hash(right));
}

export function parsedParams(raw) {
  if (typeof raw !== "string" || raw.length > 16_384) return undefined;
  const pairs = new URLSearchParams(raw);
  if (new Set(pairs.keys()).size !== [...pairs].length) return undefined;
  return pairs;
}

function telegramHash(pairs, token) {
  const body = [...pairs].filter(([key]) => key !== "hash").sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => `${key}=${value}`).join("\n");
  return createHmac("sha256", createHmac("sha256", "WebAppData").update(token).digest()).update(body).digest("hex");
}

export function telegramIdentity(raw, token, now = Date.now()) {
  if (!token) return undefined;
  const pairs = parsedParams(raw);
  if (!pairs || !equal(pairs.get("hash"), telegramHash(pairs, token))) return undefined;
  const age = Math.floor(now / 1000) - Number(pairs.get("auth_date"));
  if (!Number.isInteger(age) || age < -30 || age > 3600) return undefined;
  try {
    const user = JSON.parse(pairs.get("user") || "null");
    const id = String(user?.id ?? "");
    if (Number.isSafeInteger(user?.id) && validTelegramId(id)) return { id };
  } catch {
    return undefined;
  }
}

const sign = (stamp, secret) => createHmac("sha256", secret).update(stamp).digest("base64url");
export function sessionCookie(config, now = Date.now()) {
  const expires = String(now + 8 * 60 * 60_000);
  return `zakupka_admin=${expires}.${sign(expires, config.adminSessionSecret)}; Max-Age=28800; HttpOnly; SameSite=Strict; Path=/admin${secure(config)}`;
}

export function authorized(request, config, now = Date.now()) {
  if (!adminReady(config)) return false;
  const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)zakupka_admin=(\d+)\.([\w-]+)(?:;|$)/);
  return Boolean(cookie && Number(cookie[1]) > now && equal(cookie[2], sign(cookie[1], config.adminSessionSecret)));
}

export const secure = (config) => config.origin.startsWith("https://") ? "; Secure" : "";
export const adminReady = (config) => config.adminPassword?.length >= 16 && config.adminSessionSecret?.length >= 32;
export const sameOrigin = (request, config) => request.headers.get("origin") === config.origin;
export const privateHeaders = {
  "Cache-Control": "private, no-store",
  // Keep the browser's Origin on form POSTs without including the order URL in Referer.
  "Referrer-Policy": "strict-origin",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

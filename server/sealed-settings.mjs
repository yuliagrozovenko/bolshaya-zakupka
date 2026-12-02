import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const keyFor = (purpose, secret) => createHash("sha256").update(purpose + "\0" + secret).digest();

export function seal(value, secret, purpose) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(purpose, secret), iv);
  const bytes = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), bytes].map((part) => part.toString("base64url")).join(".");
}

export function unseal(value, secret, purpose) {
  if (!value) return "";
  const [iv, tag, bytes] = value.split(".").map((part) => Buffer.from(part, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", keyFor(purpose, secret), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(bytes), cipher.final()]).toString("utf8");
}

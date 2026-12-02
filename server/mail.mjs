import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { validEmail } from "./store.mjs";

export const defaultEmailSubject = "Ваша книга «Большая закупка»";
export const defaultEmailBody = "Спасибо за покупку! Скачайте книгу по ссылке:\n{link}";

const keyFor = (secret) => createHash("sha256").update("shop-smtp\0" + secret).digest();

function seal(password, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
}

function unseal(value, secret) {
  if (!value) return "";
  const [iv, tag, bytes] = value.split(".").map((part) => Buffer.from(part, "base64url"));
  const cipher = createDecipheriv("aes-256-gcm", keyFor(secret), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(bytes), cipher.final()]).toString("utf8");
}

function environmentProfile(config) {
  if (!config.smtpUrl || !config.smtpFrom) return undefined;
  try {
    const url = new URL(config.smtpUrl);
    if (!["smtp:", "smtps:"].includes(url.protocol)) return undefined;
    return {
      host: url.hostname, port: url.port || (url.protocol === "smtps:" ? "465" : "587"),
      tls: url.protocol === "smtps:" ? "tls" : "starttls", user: decodeURIComponent(url.username),
      from: config.smtpFrom, hasPassword: Boolean(url.password),
    };
  } catch { return undefined; }
}

export function mailOptions(config, settings) {
  const mail = settings.mail;
  if (!mail) return environmentProfile(config) ? { url: config.smtpUrl, from: config.smtpFrom } : undefined;
  if (!mail.enabled || !mail.profile) return undefined;
  const profile = mail.profile;
  try {
    const url = new URL(`${profile.tls === "tls" ? "smtps" : "smtp"}://${profile.host}:${profile.port}`);
    url.username = encodeURIComponent(profile.user);
    url.password = encodeURIComponent(unseal(profile.password, config.adminSessionSecret));
    if (profile.tls === "starttls") url.searchParams.set("requireTLS", "true");
    return { url: url.href, from: profile.from };
  } catch { return undefined; }
}

export function mailFormValues(config, settings) {
  const saved = settings.mail;
  const profile = saved?.profile ?? environmentProfile(config);
  return {
    enabled: saved?.enabled ?? Boolean(profile), host: profile?.host ?? "", port: profile?.port ?? "465",
    tls: profile?.tls ?? "tls", user: profile?.user ?? "", from: profile?.from ?? "",
    hasPassword: Boolean(profile?.password || profile?.hasPassword),
    subject: saved?.subject || defaultEmailSubject, body: saved?.body || defaultEmailBody,
  };
}

export function parseMailForm(form, config, settings) {
  const value = (name) => String(form.get(name) || "").trim();
  const subject = value("emailSubject");
  const body = value("emailBody");
  if (subject.length > 150 || /[\r\n]/.test(subject) || body.length > 4000) throw new Error("Проверьте текст письма");
  if (form.get("smtpEnabled") !== "1") {
    return { enabled: false, profile: settings.mail?.profile ?? null, subject, body };
  }
  const host = value("smtpHost").toLowerCase();
  const port = value("smtpPort");
  const tls = value("smtpTls");
  const user = value("smtpUser");
  const from = value("smtpFrom");
  let password = String(form.get("smtpPassword") || "");
  if (!/^[a-z\d][a-z\d.-]{0,252}$/i.test(host) || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535
      || !["tls", "starttls"].includes(tls) || !validEmail(from)
      || user.length > 254 || password.length > 512 || /[\r\n]/.test(user + password)) {
    throw new Error("Проверьте настройки отправителя");
  }
  const old = mailFormValues(config, settings);
  const sameServer = old.host.toLowerCase() === host && old.port === port && old.tls === tls && old.user === user;
  if (!password && sameServer && old.hasPassword) {
    password = settings.mail?.profile
      ? unseal(settings.mail.profile.password, config.adminSessionSecret)
      : decodeURIComponent(new URL(config.smtpUrl).password);
  }
  if (Boolean(password) !== Boolean(user)) throw new Error("Укажите логин и пароль приложения");
  return { enabled: true, profile: { host, port, tls, user, from, password: password ? seal(password, config.adminSessionSecret) : "" }, subject, body };
}

export function bookEmail(settings, link, test) {
  if (test) return { subject: "Тестовая оплата подтверждена.", text: "Тестовая оплата подтверждена.\n" + link };
  const subject = settings.mail?.subject || defaultEmailSubject;
  const template = settings.mail?.body || defaultEmailBody;
  const text = template.includes("{link}") ? template.replaceAll("{link}", link) : template + "\n\n" + link;
  return { subject, text };
}

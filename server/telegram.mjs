import { randomBytes } from "node:crypto";
import { request } from "node:https";
import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";

class TelegramError extends Error {
  constructor(code, retryAfter) {
    super("Telegram отклонил запрос");
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

class TelegramNetworkError extends Error {
  constructor(beforeRequest) {
    super("Сеть Telegram не ответила");
    this.beforeRequest = beforeRequest;
  }
}

function agentFor(address) {
  const url = new URL(address);
  if (!url.hostname || (url.pathname !== "" && url.pathname !== "/") || url.search || url.hash) {
    throw new Error("Проверьте адрес прокси Telegram");
  }
  if (["http:", "https:"].includes(url.protocol)) return new HttpsProxyAgent(url);
  if (["socks5:", "socks5h:"].includes(url.protocol)) return new SocksProxyAgent(url);
  throw new Error("Поддерживаются HTTP, HTTPS и SOCKS5 прокси Telegram");
}

function encodeBody(body, attachment) {
  if (!attachment) return { buffer: Buffer.from(JSON.stringify(body)), type: "application/json" };
  const file = Buffer.isBuffer(attachment)
    ? { field: "document", filename: "bolshaya-zakupka.pdf", type: "application/pdf", bytes: attachment }
    : attachment;
  const boundary = "commerce-" + randomBytes(18).toString("hex");
  const parts = Object.entries(body).map(([name, value]) => Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${typeof value === "object" ? JSON.stringify(value) : value}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.type}\r\n\r\n`),
    file.bytes, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { buffer: Buffer.concat(parts), type: `multipart/form-data; boundary=${boundary}` };
}

export function telegramHttps({ url, agent, body, attachment, timeout, ca }) {
  const { buffer, type } = encodeBody(body, attachment);
  return new Promise((resolve, reject) => {
    let authenticated = false;
    const networkError = () => reject(new TelegramNetworkError(!authenticated));
    const req = request(url, {
      agent, ca, method: "POST", signal: AbortSignal.timeout(timeout),
      headers: { "Content-Type": type, "Content-Length": buffer.length },
    }, (response) => {
      const chunks = [];
      let bytes = 0;
      response.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > 2_000_000) response.destroy(new Error("Слишком большой ответ Telegram"));
        else chunks.push(chunk);
      });
      response.on("error", networkError);
      response.on("end", () => {
        const code = response.statusCode || 502;
        let payload;
        try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
        if (authenticated && payload?.ok && code === 200) resolve(payload.result);
        else if (authenticated && payload?.ok === false && code >= 400 && code < 500) {
          reject(new TelegramError(code, payload.parameters?.retry_after));
        } else networkError();
      });
    });
    const connect = setTimeout(() => req.destroy(new Error("Таймаут подключения Telegram")), Math.min(timeout, 3000));
    connect.unref();
    req.once("socket", (socket) => {
      if (!socket.encrypted) return;
      const connected = () => {
        authenticated = socket.authorized;
        if (authenticated) clearTimeout(connect);
      };
      if (socket.authorized) connected();
      else socket.once("secureConnect", connected);
    });
    req.once("close", () => clearTimeout(connect));
    req.on("error", networkError);
    req.end(buffer);
  });
}

export function telegramClient(config, transport = telegramHttps) {
  if (!/^\d+:[\w-]+$/.test(config.telegramToken || "")) throw new Error("Токен Telegram не настроен");
  const entries = config.telegramProxies.split(/[\r\n,]+/).map((value) => value.trim()).filter(Boolean);
  if (config.telegramProxyRequired && !entries.length) throw new Error("Задайте пул прокси Telegram");
  const choices = [...new Set(entries)].map((addr, index) => ({
    label: `proxy-${index + 1}`, agent: agentFor(addr), speed: Infinity, misses: 0, readyAt: 0,
  }));
  if (!choices.length) choices.push({ label: "direct", agent: undefined, speed: Infinity, misses: 0, readyAt: 0 });
  const base = `https://api.telegram.org/bot${config.telegramToken}${config.telegramTest ? "/test" : ""}/`;
  let probePromise;
  let checkedAt = 0;

  async function attempt(proxy, method, body, timeout, attachment) {
    return transport({ url: base + method, agent: proxy.agent, body, timeout, attachment });
  }

  async function probe() {
    if (probePromise) return probePromise;
    probePromise = Promise.all(choices.map(async (proxy) => {
      const started = performance.now();
      try {
        await attempt(proxy, "getMe", {}, 2000);
        const duration = performance.now() - started;
        proxy.speed = Number.isFinite(proxy.speed) ? proxy.speed * 0.6 + duration * 0.4 : duration;
        proxy.misses = 0;
        proxy.readyAt = 0;
      } catch {
        proxy.misses += 1;
        proxy.readyAt = Date.now() + Math.min(proxy.misses * 5000, 60_000);
      }
    }));
    try { await probePromise; } finally { checkedAt = Date.now(); probePromise = undefined; }
  }

  async function call(method, body, { timeout = 8000, attachment, retry = false } = {}) {
    if (choices.length > 1 && checkedAt + 30_000 <= Date.now()) {
      if (!checkedAt) await probe();
      else void probe();
    }
    const now = Date.now();
    const deadline = now + timeout;
    const ranked = [...choices].sort((a, b) => {
      const aBlocked = a.readyAt > now;
      const bBlocked = b.readyAt > now;
      if (aBlocked !== bBlocked) return aBlocked ? 1 : -1;
      return (a.misses - b.misses) || (a.speed - b.speed) || 0;
    });
    for (const proxy of ranked) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      try {
        const result = await attempt(proxy, method, body, remaining, attachment);
        proxy.readyAt = 0;
        proxy.misses = 0;
        return result;
      } catch (error) {
        if (error instanceof TelegramError) throw error;
        proxy.misses += 1;
        proxy.readyAt = Date.now() + Math.min(60_000, proxy.misses * 5000);
        // Methods such as sendDocument have no idempotency key. Switch routes
        // immediately only when the request stayed outside Telegram.
        if (!retry && !(error instanceof TelegramNetworkError && error.beforeRequest)) break;
      }
    }
    throw new Error("Telegram временно недоступен");
  }

  return {
    call,
    probe,
    health: () => choices.map(({ label, speed, misses }) => ({
      label, latencyMs: Number.isFinite(speed) ? Math.round(speed) : null, failures: misses,
    })),
  };
}

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { paymentAlert } from "./telegram-admin.mjs";

const day = 86_400_000;
const tokenPattern = /^[A-Za-z0-9_-]{32}$/;
const defaults = {
  rubles: 1000,
  starsAmount: 0,
  starKopeks: 0,
  telegramPayments: true,
  emailMode: "link",
  telegramMode: "file",
  support: "",
  termsUrl: "",
};

const schema = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL,
  digest TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', file_id TEXT NOT NULL REFERENCES files(id),
  email TEXT, telegram_id TEXT, remote_id TEXT, checkout_id TEXT, test INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, paid_at INTEGER, note TEXT
);
CREATE INDEX IF NOT EXISTS orders_telegram ON orders(telegram_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_email ON orders(email, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS orders_payment ON orders(provider, remote_id) WHERE remote_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS payment_profiles (
  id INTEGER PRIMARY KEY, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_payment_profile (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES payment_profiles(id)
);
CREATE TABLE IF NOT EXISTS order_attribution (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  counter TEXT NOT NULL, client_id TEXT NOT NULL, yclid TEXT NOT NULL, campaigns TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS order_attribution_age ON order_attribution(created_at);
CREATE TABLE IF NOT EXISTS access (
  digest TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  provider TEXT NOT NULL, external_id TEXT NOT NULL, order_id TEXT NOT NULL REFERENCES orders(id),
  amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, recorded_at INTEGER NOT NULL,
  PRIMARY KEY(provider, external_id)
);
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY, order_id TEXT REFERENCES orders(id), channel TEXT NOT NULL, destination TEXT NOT NULL,
  kind TEXT NOT NULL, mode TEXT, body TEXT, dedupe TEXT UNIQUE, state TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0, available_at INTEGER NOT NULL, lease TEXT, error TEXT,
  created_at INTEGER NOT NULL, sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(state, available_at);
CREATE TABLE IF NOT EXISTS chats (
  telegram_id TEXT NOT NULL, message_id TEXT NOT NULL, direction TEXT NOT NULL,
  body TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(telegram_id, message_id, direction)
);
CREATE INDEX IF NOT EXISTS chats_recent ON chats(created_at DESC);
CREATE INDEX IF NOT EXISTS chats_thread ON chats(telegram_id, created_at DESC);
CREATE TABLE IF NOT EXISTS support_incoming (
  id INTEGER PRIMARY KEY, telegram_id TEXT NOT NULL, message_id TEXT NOT NULL, read_at INTEGER,
  UNIQUE(telegram_id, message_id)
);
CREATE INDEX IF NOT EXISTS support_unread ON support_incoming(telegram_id, id) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS outbox_support ON outbox(destination, created_at) WHERE kind = 'support';
CREATE INDEX IF NOT EXISTS outbox_admin_notice ON outbox(destination, created_at) WHERE kind = 'admin-notice';
CREATE TABLE IF NOT EXISTS telegram_email_drafts (
  telegram_id TEXT PRIMARY KEY, id TEXT NOT NULL, stars INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS telegram_admins (
  telegram_id TEXT PRIMARY KEY, added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, event TEXT NOT NULL, subject TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS throttle (
  key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL
);
`;

const historyQueries = {
  orders: `SELECT o.*, a.campaigns FROM orders o LEFT JOIN order_attribution a ON a.order_id = o.id
    ORDER BY o.created_at DESC, o.rowid DESC`,
  payments: "SELECT * FROM payments ORDER BY recorded_at DESC, rowid DESC",
  chats: "SELECT * FROM chats ORDER BY created_at DESC, rowid DESC",
  deliveries: `SELECT id, order_id, channel, destination, kind, mode, state, attempts, error, created_at, sent_at
    FROM outbox ORDER BY created_at DESC, rowid DESC`,
  files: "SELECT * FROM files ORDER BY created_at DESC, rowid DESC",
  audit: "SELECT * FROM audit ORDER BY id DESC",
};

const digest = (value) => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(24).toString("base64url");
/** @typedef {{id:string, provider:string, amount:number, currency:string, status:string, file_id:string,
 * email:string|null, telegram_id:string|null, remote_id:string|null, checkout_id:string|null, test:number,
 * created_at:number, expires_at:number, paid_at:number|null, note:string|null}} Purchase */
export const validEmail = (email) => typeof email === "string" && email.length <= 254
  && /^[\w.!#$%&'*+/=?^_\x60{|}~-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(email);
export const validTelegramId = (id) => typeof id === "string" && /^[1-9]\d{0,15}$/.test(id);
export const orderIdValid = (id) => typeof id === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id);
export function starsFor({ rubles, starKopeks, starsAmount = 0 }) {
  if (starsAmount > 0) return starsAmount;
  const amount = starKopeks > 0 ? Math.ceil(rubles * 100 / starKopeks) : 0;
  return amount <= 10_000 ? amount : 0;
}

export class StarsQuoteChanged extends Error {
  constructor() {
    super("Цена обновилась. Проверьте сумму и оформите заказ ещё раз.");
  }
}

export function createStore(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(resolve(directory, "commerce.sqlite"));
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
  db.exec(schema);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const history = (kind, offset = 0, limit = 50) => all(historyQueries[kind] + " LIMIT ? OFFSET ?", limit, offset);

  function transaction(work) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function settings() {
    return { ...defaults, ...Object.fromEntries(all("SELECT key, value FROM settings").map(({ key, value }) =>
      [key, JSON.parse(value)])) };
  }

  function writeSetting(key, value) {
    run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key, JSON.stringify(value));
  }

  if (!get("SELECT 1 FROM settings WHERE key = 'supportInboxInitialized'")) {
    transaction(() => {
      if (get("SELECT 1 FROM settings WHERE key = 'supportInboxInitialized'")) return;
      run(`INSERT OR IGNORE INTO support_incoming (telegram_id, message_id)
        SELECT telegram_id, message_id FROM chats
        WHERE direction = 'in' AND (instr(body, '/') <> 1)
        AND body NOT IN ('Возврат Telegram Stars', 'Оплата Telegram Stars', 'Уведомление об оплате',
          'Открыта поддержка', 'Указан email для доставки', 'Привязка покупки с сайта')
        ORDER BY rowid`);
      writeSetting("supportInboxInitialized", true);
    });
  }

  function audit(event, subject) {
    run("INSERT INTO audit (event, subject, created_at) VALUES (?, ?, ?)", event, subject, Date.now());
  }

  function saveMail(value) {
    transaction(() => {
      writeSetting("mail", value);
      audit("email_settings_updated", "SMTP");
    });
  }

  function saveMarketing(value) {
    transaction(() => {
      writeSetting("marketing", value);
      audit("marketing_settings_updated", "SEO, Метрика");
    });
  }

  function saveSaleTerms(value) {
    transaction(() => {
      writeSetting("saleTerms", value);
      audit("sale_terms_saved", value.enabled ? "Опубликовано" : "Черновик");
    });
  }

  /** @param {string|null} [orderId] */
  const paymentProfile = (orderId = null) => get(`SELECT id, payload FROM payment_profiles WHERE id =
    CASE WHEN ? IS NULL THEN (SELECT value FROM settings WHERE key = 'paymentProfileId')
    ELSE COALESCE((SELECT profile_id FROM order_payment_profile WHERE order_id = ?),
      (SELECT value FROM settings WHERE key = 'legacyPaymentProfileId')) END`, orderId, orderId);

  function savePaymentProfile(payload, legacy, expectedId, provider) {
    return transaction(() => {
      if ((paymentProfile()?.id ?? null) !== expectedId) return false;
      const add = (value) => Number(run("INSERT INTO payment_profiles (payload) VALUES (?)", value).lastInsertRowid);
      if (expectedId === null) writeSetting("legacyPaymentProfileId", add(legacy));
      writeSetting("paymentProfileId", add(payload));
      audit("payment_settings_updated", provider);
      return true;
    });
  }

  function updateSettings(input) {
    const saved = {};
    for (const [key, value] of Object.entries(input)) {
      if (key === "rubles" && Number.isSafeInteger(value) && value >= 1 && value <= 100_000) saved[key] = value;
      else if (key === "starsAmount" && Number.isSafeInteger(value) && value >= 0 && value <= 10_000) saved[key] = value;
      else if (key === "starKopeks" && Number.isSafeInteger(value) && value >= 0 && value <= 100_000) saved[key] = value;
      else if (key === "telegramPayments" && typeof value === "boolean") saved[key] = value;
      else if ((key === "emailMode" || key === "telegramMode") && ["file", "link"].includes(value)) saved[key] = value;
      else if (key === "support" && typeof value === "string" && value.length <= 200) saved[key] = value;
      else if (key === "termsUrl" && typeof value === "string" && value.length <= 400
          && (value === "" || /^https:\/\/[^\s]+$/.test(value))) saved[key] = value;
      else throw new Error("Недопустимая настройка");
    }
    return transaction(() => {
      for (const [key, value] of Object.entries(saved)) writeSetting(key, value);
      audit("settings_updated", Object.keys(saved).join(","));
      return settings();
    });
  }

  function addFile(file) {
    return transaction(() => {
      run("INSERT INTO files (id, name, size, digest, created_at) VALUES (?, ?, ?, ?, ?)",
        file.id, file.name, file.size, file.digest, Date.now());
      writeSetting("fileId", file.id);
      audit("file_replaced", file.id);
      return file;
    });
  }

  function grant(orderId, kind = "buyer", lifetime = 90 * day) {
    const token = newToken();
    run("INSERT INTO access (digest, order_id, kind, expires_at) VALUES (?, ?, ?, ?)",
      digest(token), orderId, kind, Date.now() + lifetime);
    return token;
  }

  const order = (id) => /** @type {Purchase|undefined} */ (get("SELECT * FROM orders WHERE id = ?", id));
  function byToken(token, kind) {
    if (typeof token !== "string" || !tokenPattern.test(token)) return undefined;
    return /** @type {Purchase|undefined} */ (get(`SELECT o.* FROM orders o JOIN access a ON a.order_id = o.id
      WHERE a.digest = ? AND a.kind = ? AND a.expires_at > ?`, digest(token), kind, Date.now()));
  }

  /** @param {{provider:string, email?:string|null, telegramId?:string|null, test?:boolean, expectedAmount?:number}} details */
  function insertOrder({ provider, email = null, telegramId = null, test = false, expectedAmount }) {
    if (!["yoomoney", "yookassa", "stars"].includes(provider)) throw new Error("Неизвестный способ оплаты");
    if (email !== null && !validEmail(email)) throw new Error("Проверьте адрес электронной почты");
    if ((telegramId !== null || provider === "stars") && !validTelegramId(telegramId)) throw new Error("Войдите в Telegram");
    const config = settings();
    const currency = provider === "stars" ? "XTR" : "RUB";
    const total = currency === "XTR" ? starsFor(config) : config.rubles * 100;
    if (!config.fileId || total <= 0) throw new Error("Продажи пока недоступны");
    if (provider === "stars" && !config.telegramPayments) throw new Error("Оплата в Telegram выключена");
    if (provider === "stars" && expectedAmount !== undefined && expectedAmount !== total) throw new StarsQuoteChanged();
    const id = randomUUID();
    const now = Date.now();
    run(`INSERT INTO orders (id, provider, amount, currency, file_id, email, telegram_id, test, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, provider, total, currency, config.fileId,
    email?.toLowerCase() ?? null, telegramId, test ? 1 : 0, now, now + 60 * 60 * 1000);
    if (provider === "stars") audit("telegram_terms_accepted", id);
    return /** @type {Purchase} */ (order(id));
  }

  /** @param {Parameters<typeof insertOrder>[0] & {paymentProfileId?: number|null, attribution?: {counter: string, clientId: string, yclid: string, campaigns: Record<string, string>}}} details */
  function createOrder(details) {
    return transaction(() => {
      const purchase = insertOrder(details);
      if (details.paymentProfileId != null) {
        run("INSERT INTO order_payment_profile (order_id, profile_id) VALUES (?, ?)", purchase.id, details.paymentProfileId);
      }
      if (details.attribution && !purchase.test) {
        const { counter, clientId, yclid, campaigns } = details.attribution;
        const now = Date.now();
        run("DELETE FROM order_attribution WHERE created_at < ?", now - 30 * day);
        run(`INSERT INTO order_attribution (order_id, counter, client_id, yclid, campaigns, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`, purchase.id, counter, clientId, yclid, JSON.stringify(campaigns), now);
      }
      return { order: purchase, token: grant(purchase.id) };
    });
  }

  const emailDraft = (telegramId) =>
    get("SELECT * FROM telegram_email_drafts WHERE telegram_id = ? AND expires_at > ?", telegramId, Date.now());
  const hasInvoice = (updateId) => Boolean(get("SELECT 1 FROM outbox WHERE dedupe = ?", `invoice:${updateId}`));

  function promptForEmail({ telegramId, stars, updateId, prompt }) {
    transaction(() => {
      const dedupe = `reply:${updateId}`;
      if (hasInvoice(updateId) || get("SELECT 1 FROM outbox WHERE dedupe = ?", dedupe)) return;
      const id = newToken();
      const now = Date.now();
      run("DELETE FROM telegram_email_drafts WHERE expires_at <= ?", now);
      run(`INSERT INTO telegram_email_drafts (telegram_id, id, stars, expires_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(telegram_id) DO UPDATE SET id = excluded.id, stars = excluded.stars, expires_at = excluded.expires_at`,
        telegramId, id, stars, now + 15 * 60_000);
      enqueue({ channel: "telegram", destination: telegramId, kind: "message", body: JSON.stringify(prompt(id)), dedupe });
    });
  }

  function queueStarsInvoice({ telegramId, test, expectedAmount, updateId, invoiceFor, email = null, draftId = null }) {
    return transaction(() => {
      const dedupe = `invoice:${updateId}`;
      if (hasInvoice(updateId)) return;
      if (draftId) {
        const draft = emailDraft(telegramId);
        if (draft?.id !== draftId || draft.stars !== expectedAmount) return;
      }
      const purchase = insertOrder({ provider: "stars", telegramId, test, expectedAmount, email });
      enqueue({ orderId: purchase.id, channel: "telegram", destination: telegramId, kind: "invoice",
        body: JSON.stringify(invoiceFor(purchase)), dedupe });
      if (draftId) run("DELETE FROM telegram_email_drafts WHERE telegram_id = ?", telegramId);
      return purchase;
    });
  }

  function enqueue({ orderId = null, channel, destination, kind, mode = null, body = null, dedupe = null }) {
    const id = randomUUID();
    const now = Date.now();
    run(`INSERT INTO outbox (id, order_id, channel, destination, kind, mode, body, dedupe, available_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(dedupe) DO NOTHING`,
      id, orderId, channel, destination, kind, mode, body, dedupe, now, now);
    return id;
  }

  const telegramAdmins = () => all("SELECT telegram_id FROM telegram_admins ORDER BY added_at, telegram_id")
    .map((item) => item.telegram_id);
  const isTelegramAdmin = (id) => Boolean(get("SELECT 1 FROM telegram_admins WHERE telegram_id = ?", id));

  function setTelegramAdmin(id, enabled) {
    if (!validTelegramId(id)) return false;
    return transaction(() => {
      const changed = enabled
        ? run("INSERT OR IGNORE INTO telegram_admins (telegram_id, added_at) VALUES (?, ?)", id, Date.now()).changes
        : run("DELETE FROM telegram_admins WHERE telegram_id = ?", id).changes;
      if (changed) audit(enabled ? "telegram_admin_added" : "telegram_admin_removed", id);
      if (changed && !enabled) {
        run(`UPDATE outbox SET state = 'failed', lease = NULL, error = 'Доступ к уведомлениям удалён'
          WHERE kind = 'admin-notice' AND destination = ? AND state IN ('queued', 'running')`, id);
      }
      return true;
    });
  }

  function queueAdminNotice(telegramId, key, text, page, chat = null) {
    enqueue({ channel: "telegram", destination: telegramId, kind: "admin-notice",
      body: JSON.stringify({ text, page, chat }), dedupe: `admin-notice:${telegramId}:${key}` });
  }

  function notifyTelegramAdmins(key, text, page, chat = null) {
    for (const id of telegramAdmins()) queueAdminNotice(id, key, text, page, chat);
  }

  function testAdminNotice(id) {
    return transaction(() => {
      if (!validTelegramId(id) || !isTelegramAdmin(id)) return false;
      queueAdminNotice(id, `test:${randomUUID()}`, "Проверка уведомлений магазина «Большая закупка»", "#telegram-admins");
      return true;
    });
  }

  function queueDelivery(purchase, channel, { mode, reason = "payment", once = true } = {}) {
    const destination = channel === "email" ? purchase.email : purchase.telegram_id;
    if (purchase.status !== "paid" || !destination) return false;
    const configured = settings()[channel === "email" ? "emailMode" : "telegramMode"];
    enqueue({ orderId: purchase.id, channel, destination, kind: "book", mode: mode ?? configured,
      dedupe: once ? `${reason}:${purchase.id}:${channel}:${destination}` : null });
    return true;
  }

  function queueBoth(purchase) {
    queueDelivery(purchase, "email");
    queueDelivery(purchase, "telegram");
  }

  function receivePayment(event) {
    return transaction(() => {
      const purchase = order(event.orderId);
      if (!purchase || purchase.provider !== event.provider) return "unknown";
      const recorded = get("SELECT * FROM payments WHERE provider = ? AND external_id = ?", event.provider, event.externalId);
      if (recorded) return recorded.order_id === purchase.id ? "duplicate" : "conflict";
      const correct = purchase.currency === event.currency && purchase.amount === event.amount
        && (event.provider !== "stars" || purchase.telegram_id === event.telegramId)
        && (!purchase.remote_id || purchase.remote_id === event.externalId);
      const accepted = correct && purchase.status === "pending";
      run(`INSERT INTO payments (provider, external_id, order_id, amount, currency, status, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`, event.provider, event.externalId, purchase.id, event.amount,
        event.currency, accepted ? "paid" : "review", Date.now());
      if (!accepted) return "review";
      run("UPDATE orders SET status = 'paid', remote_id = ?, paid_at = ? WHERE id = ?",
        event.externalId, Date.now(), purchase.id);
      queueBoth(order(purchase.id));
      if (!purchase.test) notifyTelegramAdmins(`paid:${purchase.id}`, paymentAlert("Оплачен заказ", purchase), "#orders");
      return "paid";
    });
  }

  function refund(provider, externalId) {
    return transaction(() => {
      const payment = get("SELECT * FROM payments WHERE provider = ? AND external_id = ?", provider, externalId);
      if (payment?.status !== "paid") return false;
      run("UPDATE payments SET status = 'refunded' WHERE provider = ? AND external_id = ?", provider, externalId);
      run("UPDATE orders SET status = 'refunded' WHERE id = ? AND remote_id = ?", payment.order_id, externalId);
      audit("payment_refunded", payment.order_id);
      const purchase = order(payment.order_id);
      if (purchase && !purchase.test) {
        notifyTelegramAdmins(`refund:${purchase.id}`, paymentAlert("Возврат по заказу", purchase), "#payments");
      }
      return true;
    });
  }

  function approveStars(id, telegramId, amount, currency, checkoutId) {
    if (currency !== "XTR" || !validTelegramId(telegramId) || !orderIdValid(id)) return false;
    const updated = run(`UPDATE orders SET checkout_id = ? WHERE id = ? AND provider = 'stars' AND status = 'pending'
      AND telegram_id = ? AND amount = ? AND expires_at > ? AND (checkout_id IS NULL OR checkout_id = ?)`,
      checkoutId, id, telegramId, amount, Date.now(), checkoutId);
    return updated.changes === 1;
  }

  function claim(token, telegramId) {
    if (!validTelegramId(telegramId)) return false;
    return transaction(() => {
      const purchase = byToken(token, "claim");
      if (!purchase || !["pending", "paid"].includes(purchase.status)
          || (purchase.telegram_id && purchase.telegram_id !== telegramId)) return false;
      run("UPDATE orders SET telegram_id = ? WHERE id = ?", telegramId, purchase.id);
      run("DELETE FROM access WHERE digest = ?", digest(token));
      queueDelivery(order(purchase.id), "telegram");
      return true;
    });
  }

  function attachEmail(email, lookup) {
    if (!validEmail(email)) return false;
    return transaction(() => {
      const purchase = lookup();
      if (!purchase || purchase.status !== "paid" || purchase.email) return false;
      run("UPDATE orders SET email = ? WHERE id = ?", email.toLowerCase(), purchase.id);
      queueDelivery(order(purchase.id), "email");
      return true;
    });
  }

  function addEmail(id, telegramId, email) {
    if (!validTelegramId(telegramId)) return false;
    return attachEmail(email, () => {
      const purchase = order(id);
      return purchase?.telegram_id === telegramId ? purchase : undefined;
    });
  }

  const addBuyerEmail = (token, email) => attachEmail(email, () => byToken(token, "buyer"));

  /** @returns {{ orders: Purchase[], hasMore: boolean }} */
  function telegramOrderPage(id, page, paidOnly = false) {
    const size = 10;
    const rows = all(`SELECT * FROM orders WHERE telegram_id = ? AND (? = 0 OR status = 'paid')
      ORDER BY CASE status WHEN 'paid' THEN 0 WHEN 'refunded' THEN 1 ELSE 2 END,
      COALESCE(paid_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`, id, Number(paidOnly), size + 1, page * size);
    return { orders: rows.slice(0, size), hasMore: rows.length > size };
  }

  function recoverEmail(email) {
    const purchases = all("SELECT id FROM orders WHERE email = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 20", email);
    if (purchases.length) enqueue({ channel: "email", destination: email, kind: "recovery",
      body: JSON.stringify(purchases.map(({ id }) => id)) });
  }

  function sendManually(id, channel, mode) {
    if (!["telegram", "email"].includes(channel) || !["file", "link"].includes(mode)) return false;
    return transaction(() => {
      const purchase = order(id);
      if (!purchase || !queueDelivery(purchase, channel, { mode, once: false })) return false;
      audit("delivery_requested", id);
      return true;
    });
  }

  function noteOrder(id, note) {
    if (typeof note !== "string" || note.length > 2000) return false;
    return transaction(() => {
      if (!run("UPDATE orders SET note = ? WHERE id = ?", note, id).changes) return false;
      audit("order_reviewed", id);
      return true;
    });
  }

  function logChat(telegramId, messageId, direction, body) {
    return run(`INSERT OR IGNORE INTO chats (telegram_id, message_id, direction, body, created_at)
      VALUES (?, ?, ?, ?, ?)`, telegramId, String(messageId), direction, body.slice(0, 4096), Date.now());
  }

  function logSupportMessage(telegramId, messageId, body) {
    transaction(() => {
      const saved = logChat(telegramId, messageId, "in", body);
      if (!saved.changes) return;
      run("INSERT INTO support_incoming (telegram_id, message_id) VALUES (?, ?)", telegramId, String(messageId));
      const preview = body.length > 600 ? body.slice(0, 600) + "…" : body;
      notifyTelegramAdmins(`support:${telegramId}:${messageId}`, "Новое сообщение в поддержку\n\n" + preview, "#messages", telegramId);
    });
  }

  const hasChat = (id) => Boolean(get("SELECT 1 FROM chats WHERE telegram_id = ? LIMIT 1", id)
    || get("SELECT 1 FROM orders WHERE telegram_id = ? LIMIT 1", id));

  function supportContacts(page) {
    return all(`WITH contacts AS (
        SELECT telegram_id, MAX(created_at) AS recent FROM chats WHERE direction = 'in' GROUP BY telegram_id
      )
      SELECT c.telegram_id, c.recent, (
        SELECT substr(body, 1, 120) FROM chats WHERE telegram_id = c.telegram_id AND direction = 'in'
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      ) AS preview, (SELECT count(*) FROM support_incoming i WHERE i.telegram_id = c.telegram_id AND i.read_at IS NULL) AS unread
      FROM contacts c ORDER BY c.recent DESC, c.telegram_id LIMIT 11 OFFSET ?`, (page - 1) * 10);
  }

  function supportThread(chat, page) {
    return all(`SELECT * FROM (
        SELECT c.direction, c.body, c.created_at, NULL AS state, NULL AS error, c.rowid AS position,
          CASE WHEN i.read_at IS NULL THEN i.id END AS unread
          FROM chats c LEFT JOIN support_incoming i
            ON c.direction = 'in' AND i.telegram_id = c.telegram_id AND i.message_id = c.message_id
          WHERE c.telegram_id = ?
        UNION ALL
        SELECT 'out', json_extract(body, '$.text'), created_at, state, error, rowid, NULL
          FROM outbox WHERE kind = 'support' AND destination = ? AND state <> 'sent'
      ) ORDER BY created_at DESC, position DESC LIMIT 31 OFFSET ?`, chat, chat, (page - 1) * 30);
  }

  const supportUnread = () => get("SELECT count(*) AS total FROM support_incoming WHERE read_at IS NULL").total;

  const newestSupport = () => all(`SELECT substr(c.body, 1, 360) AS preview
    FROM support_incoming i JOIN chats c ON c.telegram_id = i.telegram_id AND c.message_id = i.message_id AND c.direction = 'in'
    WHERE i.read_at IS NULL ORDER BY i.id DESC LIMIT 5`);

  function markSupportRead(chat, through) {
    if (!validTelegramId(chat) || !Number.isSafeInteger(through) || through < 1) return false;
    if (!get("SELECT 1 FROM support_incoming WHERE id = ? AND telegram_id = ?", through, chat)) return false;
    run(`UPDATE support_incoming SET read_at = ?
      WHERE telegram_id = ? AND read_at IS NULL AND id <= ?`, Date.now(), chat, through);
    return true;
  }

  function adminNoticeStatus(id) {
    return get(`SELECT state, error, created_at, sent_at FROM outbox
      WHERE kind = 'admin-notice' AND destination = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, id);
  }

  function queueSupportReply(chat, text, requestId) {
    if (!validTelegramId(chat) || typeof text !== "string" || !text.trim()
        || text.length > 2000 || !orderIdValid(requestId)) return false;
    return transaction(() => {
      if (!hasChat(chat)) return false;
      const dedupe = `support:${chat}:${requestId}`;
      if (get("SELECT 1 FROM outbox WHERE dedupe = ?", dedupe)) return true;
      enqueue({ channel: "telegram", destination: chat, kind: "support", body: JSON.stringify({ text }), dedupe });
      audit("admin_reply", chat);
      return true;
    });
  }

  function finishSupportReply(job, messageId, text) {
    transaction(() => {
      if (!finishDelivery(job).changes) return;
      logChat(job.destination, messageId, "out", text);
    });
  }

  function takeDelivery(channel) {
    return transaction(() => {
      const now = Date.now();
      const job = get(`SELECT * FROM outbox WHERE state IN ('queued', 'running') AND available_at <= ?
        AND (? IS NULL OR channel = ?) ORDER BY available_at, created_at, rowid LIMIT 1`, now, channel ?? null, channel ?? null);
      if (!job) return undefined;
      const lease = randomUUID();
      run("UPDATE outbox SET state = 'running', attempts = attempts + 1, available_at = ?, lease = ? WHERE id = ?",
        now + 120_000, lease, job.id);
      return { ...job, attempts: job.attempts + 1, lease };
    });
  }

  function finishDelivery(job, failure = null, permanent = false, retryAfter = 0) {
    const now = Date.now();
    const state = failure ? (permanent || job.attempts >= 6 ? "failed" : "queued") : "sent";
    const next = now + Math.max(retryAfter, Math.min(60 * 60_000, 30_000 * (2 ** (job.attempts - 1))));
    return run(`UPDATE outbox SET state = ?, available_at = ?, lease = NULL, sent_at = ?, error = ?
      WHERE id = ? AND lease = ?`, state, next, failure ? null : now, failure, job.id, job.lease);
  }

  function allow(key, limit, period) {
    const now = Date.now();
    // Discard expired buckets periodically without keeping plain IPs or email addresses.
    if (Math.random() < 0.02) run("DELETE FROM throttle WHERE window_start < ?", now - day);
    const row = get(`INSERT INTO throttle (key, window_start, hits) VALUES (?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET
      hits = CASE WHEN window_start <= ? THEN 1 ELSE hits + 1 END,
      window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END
      RETURNING hits`, digest(key), now, now - period, now - period, now);
    return row.hits <= limit;
  }

  return {
    db, directory, settings, updateSettings, saveMail, saveMarketing, saveSaleTerms, paymentProfile, savePaymentProfile,
    addFile, audit, grant, byToken, order, createOrder, receivePayment,
    refund, approveStars, claim, addEmail, addBuyerEmail, telegramOrderPage, recoverEmail, sendManually, noteOrder, logChat,
    queueStarsInvoice, hasInvoice, promptForEmail, emailDraft,
    clearEmailDraft: (id) => run("DELETE FROM telegram_email_drafts WHERE telegram_id = ?", id),
    hasChat, supportContacts, supportThread, supportUnread, newestSupport, markSupportRead, queueSupportReply, finishSupportReply, logSupportMessage,
    telegramAdmins, isTelegramAdmin, setTelegramAdmin, queueAdminNotice, testAdminNotice, adminNoticeStatus,
    telegramSales: () => all(`SELECT currency, COUNT(*) AS orders, SUM(amount) AS total FROM orders
      WHERE status = 'paid' AND test = 0 AND paid_at >= ? GROUP BY currency ORDER BY currency`, Date.now() - day),
    enqueue, takeDelivery, finishDelivery, allow,
    storeRemoteId: (id, remoteId) => run("UPDATE orders SET remote_id = ? WHERE id = ? AND remote_id IS NULL", remoteId, id),
    byRemoteId: (provider, remoteId) => get("SELECT * FROM orders WHERE provider = ? AND remote_id = ?", provider, remoteId),
    file: (id) => get("SELECT * FROM files WHERE id = ?", id),
    cursor: () => settings().telegramOffset ?? 0,
    setCursor: (offset) => writeSetting("telegramOffset", offset),
    setProxyHealth: (health) => writeSetting("proxyHealth", health),
    setTelegramAvatar: (revision) => writeSetting("telegramAvatar", revision),
    adConversions: (counter, start, end) => all(`SELECT a.yclid, a.client_id, o.paid_at, o.amount
      FROM order_attribution a JOIN orders o ON o.id = a.order_id
      WHERE a.counter = ? AND (a.yclid <> '' OR a.client_id <> '') AND o.status = 'paid'
        AND o.test = 0 AND o.currency = 'RUB' AND o.paid_at >= ? AND o.paid_at < ?
      ORDER BY o.paid_at, o.id`, counter, start, end),
    history,
    snapshot: (offset = 0) => Object.fromEntries(Object.keys(historyQueries).map((kind) => [kind, history(kind, offset)])),
  };
}

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createStore, starsFor } from "../server/store.mjs";
import { uploadPdf, downloadResponse } from "../server/files.mjs";
import { moneyNotice, moneyFormFields, syncKassa } from "../server/payments.mjs";
import { paymentConfig, savePaymentSettings } from "../server/payment-settings.mjs";
import { authorized, sessionCookie, telegramIdentity } from "../server/security.mjs";
import { telegramClient } from "../server/telegram.mjs";
import { handleTelegramBatch, handleTelegramUpdate } from "../server/bot.mjs";
import { createStarsInvoice } from "../server/stars.mjs";
import { deliveryWorker } from "../server/delivery.mjs";
import { mailFormValues, mailOptions, parseMailForm } from "../server/mail.mjs";
import { conversionFile, exportDates, readAttribution } from "../server/marketing.mjs";

const original = Buffer.from("%PDF-1.7\nBooks v1\n%%EOF");
const replacement = Buffer.from("%PDF-1.7\nBooks v2\n%%EOF");
const sampleEmail = "buyer@example.test";
const config = {
  origin: "https://shop.example.test", telegramToken: "123:Test_Token", telegramTest: false,
  yooMoneyWallet: "410011234567890", telegramProxies: "", smtpFrom: "shop@example.test",
};

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "book-commerce-test-"));
  const store = createStore(directory);
  t.after(async () => { store.db.close(); await rm(directory, { recursive: true, force: true }); });
  const file = await uploadPdf(store, "cookbook.pdf", original);
  store.updateSettings({ rubles: 1000, starKopeks: 250, termsUrl: "https://shop.example.test/terms" });
  return { store, file };
}

function yoomoneyProof(fields) {
  const values = {
    notification_type: "card-incoming", operation_id: "txn-1", amount: "970.00", withdraw_amount: "1000.00",
    currency: "643", datetime: "2026-12-02T08:28:34Z", sender: "", unaccepted: "false", codepro: "false", ...fields,
  };
  const content = Object.keys(values).sort().map((key) => key + "=" + encodeURIComponent(values[key])).join("&");
  return content + "&sign=" + createHmac("sha256", "demo").update(content).digest("hex");
}

test("legacy support messages are visible and a question during email entry is saved", async (t) => {
  const { store } = await fixture(t);
  const buyer = "12014";
  store.logChat(buyer, 1, "in", "/start");
  store.logChat(buyer, 2, "in", "Ссылка на скачивание истекла");
  store.db.prepare("DELETE FROM settings WHERE key = 'supportInboxInitialized'").run();
  const reopened = createStore(store.directory);
  try {
    assert.equal(reopened.supportUnread(), 1);
    assert.equal(reopened.supportThread(buyer, 1).filter((entry) => entry.unread).length, 1);
    reopened.promptForEmail({ telegramId: buyer, stars: 400, updateId: 3, prompt: () => ({ text: "Укажите email" }) });
    await handleTelegramUpdate({
      update_id: 4, message: { message_id: 4, chat: { id: Number(buyer), type: "private" },
        from: { id: Number(buyer) }, text: "Помогите открыть книгу" },
    }, { config, store: reopened });
    assert.equal(reopened.supportUnread(), 2);
    assert(reopened.emailDraft(buyer));
    const newest = reopened.supportThread(buyer, 1).find((entry) => entry.body === "Помогите открыть книгу");
    assert(newest.unread);
    assert(reopened.markSupportRead(buyer, newest.unread));
    assert.equal(reopened.supportUnread(), 0);
  } finally { reopened.db.close(); }
});

test("ЮKassa keeps the account that created a payment when the active provider changes", async (t) => {
  const { store } = await fixture(t);
  const base = { ...config, adminSessionSecret: "configured-fixture-session-secret-for-payment-settings",
    yooKassaShopId: "812345", yooKassaMode: "test", yooKassaKey: "test_legacy" };
  const first = store.createOrder({ provider: "yookassa", test: true }).order;
  const kassa = (values) => new URLSearchParams({ kassaEnabled: "1", shopId: "812346", kassaKey: "test_second",
    kassaMode: "test", receiptMode: "", receiptVat: "1", receiptSubject: "intellectual_activity", ...values });
  savePaymentSettings(kassa({ revision: "" }), "ЮKassa", base, store);
  const active = paymentConfig(base, store);
  const second = store.createOrder({ provider: "yookassa", test: true, paymentProfileId: active.paymentProfileId }).order;
  assert.throws(() => savePaymentSettings(kassa({ revision: active.paymentProfileId, kassaKey: "", kassaMode: "live" }),
    "ЮKassa", base, store), { code: "kassa-required" });
  savePaymentSettings(kassa({ revision: active.paymentProfileId, kassaEnabled: "", kassaKey: "" }), "ЮKassa", base, store);
  assert.equal(paymentConfig(base, store).yooKassaEnabled, false);
  assert(!store.paymentProfile().payload.includes("test_second"));
  for (const [purchase, credentials] of [[first, "812345:test_legacy"], [second, "812346:test_second"]]) {
    store.storeRemoteId(purchase.id, purchase.id);
    await syncKassa(store, base, store.order(purchase.id), async (_url, init) => {
      assert.equal(init.headers.Authorization, "Basic " + Buffer.from(credentials).toString("base64"));
      return Response.json({ id: purchase.id, metadata: { order: purchase.id }, test: true,
        paid: true, status: "succeeded", amount: { value: "1000.00", currency: "RUB" } });
    });
    assert.equal(store.order(purchase.id).status, "paid");
  }
});

test("advertising CSV reports only settled, attributed web purchases", async (t) => {
  const { store } = await fixture(t);
  const counter = "123";
  const attribution = readAttribution(JSON.stringify({
    counter, clientId: "123456789", yclid: "bad,input", utm_source: "yandex", utm_campaign: "Домашние заготовки",
    utm_term: "+danger@injection", email: sampleEmail,
  }), counter);
  assert.deepEqual(attribution, { counter, clientId: "123456789", yclid: "",
    campaigns: { utm_source: "yandex", utm_campaign: "Домашние заготовки" } });
  assert.equal(readAttribution(JSON.stringify({ counter: "321", clientId: "123" }), counter), undefined);
  const first = store.createOrder({ provider: "yoomoney", email: sampleEmail, attribution }).order;
  const returned = store.createOrder({ provider: "yoomoney", attribution }).order;
  const mock = store.createOrder({ provider: "yookassa", test: true, attribution }).order;
  store.createOrder({ provider: "yoomoney", attribution });
  for (const order of [first, returned, mock]) {
    const proof = { orderId: order.id, provider: order.provider, externalId: order.id, amount: 100_000, currency: "RUB" };
    assert.equal(store.receivePayment(proof), "paid");
    assert.equal(store.receivePayment(proof), "duplicate");
  }
  assert(store.refund("yoomoney", returned.id));
  const now = Date.now() + 1000;
  const csv = conversionFile(store, counter, exportDates(store.order(first.id).paid_at).last, now);
  assert.match(csv, /\r\n123456789,,book_purchase,\d+,1000\.00,RUB\r\n$/);
  assert.equal(csv.trim().split("\n").length, 2);
  assert(!csv.includes(sampleEmail) && !csv.includes(first.id));
});

test("ЮMoney confirms an exact order, replays grant no new deliveries, and original PDF survives replacement", async (t) => {
  const { store, file } = await fixture(t);
  const { order, token } = store.createOrder({ provider: "yoomoney", email: sampleEmail });
  const form = moneyFormFields(order, config, token, "wallet_card");
  assert.equal(form.sum, "1000.00");
  assert.equal(form.paymentType, "AC");
  assert.equal(downloadResponse(store, token).status, 403);
  const body = yoomoneyProof({ label: form.label });
  assert.equal(moneyNotice(body.replace("970.00", "999.00"), "demo"), undefined);
  assert.equal(moneyNotice(body + "&currency=643", "demo"), undefined);
  assert.equal(moneyNotice(yoomoneyProof({ label: form.label, test_notification: "true" }), "demo"), null);
  const wrongAmount = moneyNotice(yoomoneyProof({ label: form.label, operation_id: "wrong", withdraw_amount: "990.00" }), "demo");
  assert.equal(store.receivePayment(wrongAmount), "review");
  assert.equal(downloadResponse(store, token).status, 403);
  const proof = moneyNotice(body, "demo");
  assert.equal(store.receivePayment(proof), "paid");
  assert.equal(store.receivePayment(proof), "duplicate");
  assert.equal(store.snapshot().deliveries.length, 1);
  assert.equal(store.snapshot().payments.length, 2);

  const newFile = await uploadPdf(store, "new.pdf", replacement);
  assert.notEqual(newFile.id, file.id);
  assert.equal(store.createOrder({ provider: "yoomoney" }).order.file_id, newFile.id);
  const download = downloadResponse(store, token);
  assert.equal(download.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), original);
  assert(store.refund("yoomoney", "txn-1"));
  assert.equal(downloadResponse(store, token).status, 403);
});

test("Telegram identity is signed and bound to the exact purchase and price in Stars", async (t) => {
  const { store } = await fixture(t);
  assert.equal(starsFor(store.settings()), 400);
  store.updateSettings({ starKopeks: 333 });
  assert.equal(starsFor(store.settings()), 301);

  const now = Date.now();
  const fields = { auth_date: String(Math.floor(now / 1000)), user: '{"id":813}', signature: "external-signature" };
  const payload = Object.entries(fields).sort().map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(config.telegramToken).digest();
  const initData = new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(payload).digest("hex") }).toString();
  assert.deepEqual(telegramIdentity(initData, config.telegramToken, now), { id: "813" });
  assert.equal(telegramIdentity(initData.replace("813", "812"), config.telegramToken, now), undefined);
  assert.equal(telegramIdentity(initData, config.telegramToken, now + 3_700_000), undefined);
  const { order, invoice } = createStarsInvoice(store, config, "813", sampleEmail);
  assert.equal(invoice.currency, "XTR");
  assert.equal(invoice.prices[0].amount, 301);
  const calls = [];
  const telegram = { call: async (...args) => { calls.push(args); } };
  const ctx = { store, config, telegram };
  const pre = { id: "q", invoice_payload: order.id, currency: "XTR", total_amount: 301 };
  await handleTelegramUpdate({ pre_checkout_query: { ...pre, from: { id: 812 } } }, ctx);
  assert.equal(calls.at(-1)[1].ok, false);
  await handleTelegramUpdate({ pre_checkout_query: { ...pre, from: { id: 813 } } }, ctx);
  assert.equal(calls.at(-1)[1].ok, true);
  assert.equal(store.order(order.id).status, "pending");
  await handleTelegramUpdate({ message: { from: { id: 813 }, chat: { id: 813, type: "private" }, message_id: 1,
    successful_payment: { ...pre, telegram_payment_charge_id: "star-1" } } }, ctx);
  assert.equal(store.order(order.id).status, "paid");
  assert.deepEqual(new Set(store.snapshot().deliveries.map((row) => row.destination)), new Set(["813", sampleEmail]));
});

test("Telegram checkout is answered ahead of slow messages and a repeated button update creates one invoice", async (t) => {
  const { store } = await fixture(t);
  const buyer = { id: 813 };
  const chat = { id: 813, type: "private" };
  const { order } = createStarsInvoice(store, config, "813");
  const click = { update_id: 8, callback_query: { id: "buy", from: buyer, data: "buy:400", message: { chat } } };
  const checkout = { update_id: 9, pre_checkout_query: { id: "pay", from: buyer,
    invoice_payload: order.id, currency: "XTR", total_amount: 400 } };
  const calls = [];
  const context = { store, config, telegram: { call: async (method, body) => calls.push({ method, body }) } };
  await handleTelegramBatch([click, checkout], context);
  assert.equal(calls[0].method, "answerPreCheckoutQuery");
  assert.equal(calls[0].body.ok, true);
  assert.equal(store.cursor(), 10);
  await handleTelegramUpdate(click, context);
  assert.equal(store.snapshot().orders.length, 2);
  assert.equal(store.snapshot().deliveries.filter((item) => item.kind === "invoice").length, 1);
});

test("Telegram purchase history pages keep old paid orders reachable behind newer payment attempts", async (t) => {
  const { store } = await fixture(t);
  const ids = new Set();
  for (let index = 0; index < 11; index++) {
    const { order } = store.createOrder({ provider: "yoomoney", telegramId: "813" });
    store.receivePayment({ orderId: order.id, provider: "yoomoney", externalId: `paid-${index}`, amount: order.amount, currency: "RUB" });
    ids.add(order.id);
  }
  for (let index = 0; index < 27; index++) store.createOrder({ provider: "stars", telegramId: "813" });
  const first = store.telegramOrderPage("813", 0, true);
  const second = store.telegramOrderPage("813", 1, true);
  assert(first.hasMore);
  assert(!second.hasMore);
  assert.deepEqual(new Set([...first.orders, ...second.orders].map((order) => order.id)), ids);
  assert(store.telegramOrderPage("813", 0).orders.every((order) => order.status === "paid"));
});

test("Telegram email is optional and a confirmed purchase sends the configured letter", async (t) => {
  const { store } = await fixture(t);
  const mailConfig = { ...config, adminSessionSecret: "fixture-admin-session-secret" };
  const form = new URLSearchParams({
    smtpEnabled: "1", smtpHost: "smtp.example.test", smtpPort: "465", smtpTls: "tls",
    smtpUser: "shop@example.test", smtpFrom: "shop@example.test", smtpPassword: "pa%ss:@word",
    emailSubject: "Спасибо за покупку", emailBody: "Ваша книга доступна здесь\n{link}\nПриятного чтения!",
  });
  store.saveMail(parseMailForm(form, mailConfig, store.settings()));
  assert(!JSON.stringify(store.settings()).includes("pa%ss:@word"));
  assert.equal(mailFormValues(mailConfig, store.settings()).hasPassword, true);
  form.delete("smtpPassword");
  store.saveMail(parseMailForm(form, mailConfig, store.settings()));
  assert.equal(decodeURIComponent(new URL(mailOptions(mailConfig, store.settings()).url).password), "pa%ss:@word");

  const context = { store, config: mailConfig, telegram: { call: async () => ({}) } };
  const click = (id, data, buyer = 813) => handleTelegramUpdate({
    update_id: id, callback_query: { id: String(id), from: { id: buyer }, data, message: { chat: { id: buyer, type: "private" } } },
  }, context);
  const message = (id, text) => handleTelegramUpdate({
    update_id: id, message: { message_id: id, from: { id: 813 }, chat: { id: 813, type: "private" }, text },
  }, context);
  const skipButton = () => `skip-email:${store.emailDraft("813").id}`;
  await click(1, "buy:400");
  const skip = skipButton();
  await click(1, "buy:400");
  assert.equal(skipButton(), skip);
  await click(2, skip, 814);
  await message(3, "invalid@example");
  assert.equal(store.snapshot().orders.length, 0);
  await message(4, sampleEmail);
  await message(4, sampleEmail);
  await click(5, skip);
  const [paid] = store.snapshot().orders;
  assert.equal(paid.email, sampleEmail);
  assert.equal(store.snapshot().orders.length, 1);
  await click(6, "buy:400");
  await click(7, skipButton());
  assert.equal(store.snapshot().orders.find((order) => order.id !== paid.id).email, null);

  assert(store.approveStars(paid.id, "813", 400, "XTR", "test-checkout"));
  assert.equal(store.receivePayment({
    orderId: paid.id, provider: "stars", telegramId: "813", externalId: "test-charge", currency: "XTR", amount: 400,
  }), "paid");
  const sent = [];
  const deliver = deliveryWorker({ store, config: mailConfig, smtp: { sendMail: async (job) => sent.push(job) } });
  assert(await deliver("email"));
  assert.equal(sent[0].to, sampleEmail);
  assert.equal(sent[0].subject, "Спасибо за покупку");
  const [, link] = sent[0].text.split("\n");
  const url = new URL(link);
  assert.equal(url.origin + url.pathname, "https://shop.example.test/order");
  assert.equal(store.byToken(url.searchParams.get("order"), "buyer")?.id, paid.id);
  assert.equal(sent[0].text, `Ваша книга доступна здесь\n${link}\nПриятного чтения!`);
});

test("manual redelivery and email recovery use the stored buyer and book version", async (t) => {
  const { store } = await fixture(t);
  const { order, token } = store.createOrder({ provider: "yoomoney" });
  const claim = store.grant(order.id, "claim");
  assert(store.claim(claim, "813"));
  assert(!store.claim(claim, "812"));
  assert(!store.addBuyerEmail(token, sampleEmail));
  store.receivePayment({ orderId: order.id, provider: "yoomoney", externalId: "money-1", currency: "RUB", amount: 100_000 });
  assert(!store.addEmail(order.id, "812", sampleEmail));
  assert(store.addBuyerEmail(token, sampleEmail));
  assert(!store.addBuyerEmail(token, "someone-else@example.test"));
  assert(store.sendManually(order.id, "email", "file"));
  store.recoverEmail(sampleEmail);
  const smtp = [];
  const send = [];
  const worker = deliveryWorker({
    config, store, smtp: { sendMail: async (job) => smtp.push(job) },
    telegram: { call: async (action, body, options) => {
      send.push({ action, body, options }); return { message_id: 4 };
    } },
  });
  for (let attempt = 0; attempt < 4; attempt++) assert(await worker());
  assert.equal(await worker(), false);
  assert.equal(send[0].action, "sendDocument");
  assert.equal(send[0].body.chat_id, "813");
  assert.deepEqual(send[0].options.attachment, original);
  assert(smtp.every(({ to }) => to === sampleEmail));
  assert.equal(smtp[1].attachments[0].filename, "cookbook.pdf");
  assert.match(smtp[2].text, /https:\/\/shop\.example\.test\/order\?order=/);
  assert(store.snapshot().deliveries.every((delivery) => delivery.state === "sent"));
});

test("paid status from ЮKassa is checked server-side and a test order exposes only a fixture", async (t) => {
  const { store } = await fixture(t);
  const { order, token } = store.createOrder({ provider: "yookassa", test: true });
  const remote = "cbeb9371-715d-4c02-975d-62c51bc84079";
  store.storeRemoteId(order.id, remote);
  const response = {
    id: remote, metadata: { order: order.id }, paid: true, status: "succeeded", test: false,
    amount: { value: "1000.00", currency: "RUB" },
  };
  const check = () => syncKassa(store, { ...config, yooKassaShopId: "shop", yooKassaKey: "fixture" },
    store.order(order.id), async () => Response.json(response));
  await check();
  assert.equal(downloadResponse(store, token).status, 403);
  response.test = true;
  await check();
  assert.match(downloadResponse(store, token).headers.get("content-type"), /^text\/plain/);
  response.refunded_amount = { value: "1000.00" };
  await check();
  assert.equal(downloadResponse(store, token).status, 403);
});

test("proxy pool measures configured routes and rotates after a failed route", async () => {
  const asked = [];
  const client = telegramClient({ ...config, telegramProxies: "http://one.example:8080,http://two.example:8080" },
    async ({ url, agent }) => {
      const host = agent.proxy.hostname;
      const method = url.split("/").at(-1);
      asked.push([method, host]);
      if (method === "getMe" && host === "two.example") await new Promise((resolve) => setTimeout(resolve, 25));
      if (method === "getUpdates" && host === "one.example") throw new Error("Offline");
      return [];
    });
  await client.call("getUpdates", {}, { retry: true });
  assert.deepEqual(asked.filter(([method]) => method === "getUpdates").map(([, host]) => host), ["one.example", "two.example"]);
  assert.equal(client.health()[0].failures, 1);
});

test("admin session is signed, expiring and secure for HTTPS", () => {
  const ready = { ...config, adminPassword: "a-very-long-test-password", adminSessionSecret: "a-different-long-session-secret-used-only-in-tests" };
  const now = Date.now();
  const cookie = sessionCookie(ready, now);
  assert.match(cookie, /HttpOnly; SameSite=Strict; Path=\/admin; Secure/);
  const request = new Request(config.origin + "/admin", { headers: { cookie: cookie.split(";")[0] } });
  assert(authorized(request, ready, now));
  assert(!authorized(request, ready, now + 9 * 3600_000));
  assert(!authorized(request, { ...ready, adminSessionSecret: "rotated-secret-of-sufficient-test-length" }, now));
});

import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const web = "http://127.0.0.1:4328";
const fixture = "http://127.0.0.1:4329";
const origin = "https://shop.example.test";
const original = Buffer.from("%PDF-1.7\nTelegram purchase fixture original\n%%EOF");
const newPdf = Buffer.from("%PDF-1.7\nTelegram purchase fixture replacement\n%%EOF");
const originalHash = createHash("sha256").update(original).digest("hex");
const miniBuyer = 12012;
const botBuyer = 12013;
const observer = 12015;
const quote = 950;

const request = (path, options) => fetch(web + path, { redirect: "manual", signal: AbortSignal.timeout(6000), ...options });
const post = (path, body, headers = {}) => request(path, { method: "POST", headers: { Origin: origin, ...headers }, body });
const mini = (buyer, action, values = {}) => {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: buyer }) };
  const payload = Object.entries(fields).sort().map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update("123:Test_Token").digest();
  const hash = createHmac("sha256", secret).update(payload).digest("hex");
  const initData = new URLSearchParams({ ...fields, hash }).toString();
  return post("/api/mini", JSON.stringify({ action, initData, ...values }), { "Content-Type": "application/json" });
};

async function wait(query, description) {
  for (let attempt = 0; attempt < 75; attempt++) {
    const result = await query();
    if (result) return result;
    await sleep(200);
  }
  assert.fail(description);
}

async function telegramCalls() {
  return (await fetch(fixture + "/fixture/calls", { signal: AbortSignal.timeout(4000) })).json();
}

const call = (method, predicate) => wait(async () =>
  (await telegramCalls()).find((item) => item.method === method && predicate(item.params))?.params, `Missing ${method}`);
const chat = (id) => ({ id, type: "private" });
const buyer = (id) => ({ id, is_bot: false });
let updateId = process.argv[2] === "recover" ? 300 : 100;
function message(id, fields) {
  return { message: { ...fields, message_id: updateId + 1, chat: chat(id), from: fields.from ?? buyer(id) } };
}
async function updates(...events) {
  const response = await fetch(fixture + "/fixture/updates", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(4000),
    body: JSON.stringify(events.map((event) => ({ ...event, update_id: ++updateId }))),
  });
  assert.equal(response.status, 200);
}

async function adminHeaders() {
  const login = await post("/admin", new URLSearchParams({ action: "login", password: "fixture-admin-passphrase" }));
  assert.equal(login.status, 303);
  const value = login.headers.get("set-cookie")?.match(/zakupka_admin=([\w.-]+)/)?.[1];
  assert(value);
  return { Cookie: `zakupka_admin=${value}` };
}

async function uploadPdf(pdf, headers) {
  const form = new FormData();
  form.set("action", "upload");
  form.set("pdf", new Blob([pdf], { type: "application/pdf" }), "telegram-book.pdf");
  const response = await post("/admin", form, headers);
  assert.match(response.headers.get("location") || "", /result=saved/);
}

function assertInvoice(invoice, chatId) {
  assert.equal(invoice.currency, "XTR");
  assert.equal(invoice.provider_token, "");
  assert.equal(invoice.prices.length, 1);
  assert.equal(invoice.prices[0].amount, quote);
  if (chatId) assert.equal(String(invoice.chat_id), String(chatId));
}

function payment(account, payload, charge) {
  return message(account, { successful_payment: {
    invoice_payload: payload, currency: "XTR", total_amount: quote, telegram_payment_charge_id: charge,
  } });
}

function checkout(account, payload, id) {
  return { pre_checkout_query: { from: buyer(account), invoice_payload: payload, id, currency: "XTR", total_amount: quote } };
}

async function originalDownload(url) {
  const remote = new URL(url);
  assert.equal(remote.origin, origin);
  const response = await request(remote.pathname + remote.search);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), original);
}

await wait(() => request("/").then((response) => response.ok).catch(() => false), "Production app did not start");
if (process.argv[2] === "buy") {
  const branding = await call("setChatMenuButton", (params) => params.menu_button?.type === "web_app");
  assert.equal(branding.menu_button.web_app.url, `${origin}/mini`);
  const avatar = await call("setMyProfilePhoto", (params) => params.photo?.type === "static");
  assert.equal(avatar.photo.photo, "attach://avatar");
  assert.equal(avatar.contentType, "image/jpeg");
  const profile = await call("setMyName", (params) => params.name === "Большая закупка");
  assert.equal(profile.name, "Большая закупка");
  assert.match((await call("setMyDescription", (params) => params.description)).description, /домашних заготовок/);
  assert.match((await call("setMyShortDescription", (params) => params.short_description)).short_description, /PDF/);
  assert((await call("setMyCommands", (params) => params.commands)).commands.some((entry) => entry.command === "paysupport"));
  const admin = await adminHeaders();
  await updates(message(observer, { text: "/myid" }));
  await call("sendMessage", (params) => String(params.chat_id) === String(observer) && params.text === `Ваш Telegram ID: ${observer}`);
  const addObserver = new URLSearchParams({ action: "telegram-admin-add", telegramId: String(observer) });
  assert.equal((await post("/admin", addObserver)).status, 401);
  assert.match((await post("/admin", addObserver, admin)).headers.get("location"), /telegram-admin-added#telegram-admins/);
  await updates(message(observer, { text: "/admin" }));
  const summary = await call("sendMessage", (params) => String(params.chat_id) === String(observer) && params.text.startsWith("Продажи за последние 24 часа"));
  assert.equal(summary.reply_markup.inline_keyboard[0][0].url, `${origin}/admin?tab=orders`);
  const testNotice = await post("/admin", new URLSearchParams({ action: "telegram-admin-test", telegramId: String(observer) }), admin);
  assert.match(testNotice.headers.get("location"), /result=telegram-admin-test/);
  await call("sendMessage", (params) => String(params.chat_id) === String(observer) && params.text.startsWith("Проверка уведомлений"));
  const supportBuyer = 12014;
  const question = "Как скачать книгу после покупки?";
  const reply = "Откройте «Мои покупки» и нажмите «Скачать книгу».";
  await updates(message(supportBuyer, { text: "/start support" }));
  await updates(message(supportBuyer, { text: question }));
  await call("sendMessage", (params) => String(params.chat_id) === String(supportBuyer) && params.text.includes("Ответ придёт"));
  const notice = await call("sendMessage", (params) => String(params.chat_id) === String(observer) && params.text.startsWith("Новое сообщение"));
  assert(notice.text.includes(question));
  assert.equal(notice.reply_markup.inline_keyboard[0][0].url, `${origin}/admin?tab=messages&chat=${supportBuyer}`);
  const supportPath = `/admin?chat=${supportBuyer}`;
  const thread = await (await request(supportPath, { headers: admin })).text();
  assert(thread.includes(question));
  const supportUpdates = async () => (await request(supportPath + "&updates=1", { headers: admin })).json();
  const firstUpdate = await supportUpdates();
  assert.equal(firstUpdate.unread, 1);
  assert(firstUpdate.inbox.includes(question));
  await updates(message(observer, { text: "/inbox" }));
  const inbox = await call("sendMessage", (params) => String(params.chat_id) === String(observer) && params.text.startsWith("Непрочитанных сообщений: 1"));
  assert(inbox.text.includes(question));
  assert.equal(inbox.reply_markup.inline_keyboard[0][0].url, `${origin}/admin?tab=messages`);
  const through = firstUpdate.inbox.match(/name="through" value="(\d+)"/)?.[1];
  assert(through);
  await updates(message(supportBuyer, { text: "Уточнение к вопросу о скачивании" }));
  await call("sendMessage", (params) => String(params.chat_id) === String(observer) && params.text.includes("Уточнение к вопросу"));
  const marked = await post(supportPath, new URLSearchParams({ action: "support-read", chat: String(supportBuyer), through }), admin);
  assert.match(marked.headers.get("location"), /chat=12014.*result=support-read#messages/);
  assert.equal((await supportUpdates()).unread, 1);
  const replyForm = { action: "reply", chat: String(supportBuyer), text: reply, requestId: randomUUID() };
  for (let attempt = 0; attempt < 2; attempt++) {
    const queued = await post("/admin", new URLSearchParams(replyForm), admin);
    assert.match(queued.headers.get("location"), /chat=12014.*result=reply-queued#reply/);
  }
  await call("sendMessage", (params) => String(params.chat_id) === String(supportBuyer) && params.text === reply);
  await wait(async () => (await (await request(supportPath, { headers: admin })).text()).includes(reply), "Reply missing in admin");
  assert.equal((await telegramCalls()).filter(({ params }) => params.text === reply).length, 1);
  const setStars = (enabled) => post("/admin", new URLSearchParams({
    action: "payment-stars", starKopeks: "250", ...(enabled ? { starsEnabled: "1" } : {}),
  }), admin);
  assert.match((await setStars(false)).headers.get("location"), /result=saved/);
  assert.equal((await (await mini(miniBuyer, "list")).json()).ready, false);
  assert.equal((await mini(miniBuyer, "buy", { accepted: true, expectedStars: quote })).status, 400);
  assert.match((await setStars(true)).headers.get("location"), /result=saved/);
  assert.equal((await (await mini(miniBuyer, "list")).json()).ready, true);
  assert.equal((await (await mini(miniBuyer, "list")).json()).stars, 400);
  const setExactStars = (starsAmount) => post("/admin?tab=stars", new URLSearchParams({
    action: "payment-stars", starsEnabled: "1", starsAmount,
  }), admin);
  assert.match((await setExactStars("950.3")).headers.get("location"), /result=stars-invalid.*tab=stars|tab=stars.*result=stars-invalid/);
  const fixed = await setExactStars(String(quote));
  assert.match(fixed.headers.get("location"), /tab=stars.*result=saved/);
  const exactQuote = await (await mini(miniBuyer, "list")).json();
  assert.equal(exactQuote.stars, quote);
  assert.equal(exactQuote.rubles, 1000);
  assert.match(await (await request("/admin?tab=stars", { headers: admin })).text(), /value="950"/);
  await uploadPdf(original, admin);
  const settings = await post("/admin", new URLSearchParams({
    action: "settings", rubles: "1000", starKopeks: "250", emailMode: "link", telegramMode: "file",
    termsUrl: `${origin}/terms`,
  }), admin);
  assert.match(settings.headers.get("location") || "", /result=saved/);
  assert.equal((await mini(miniBuyer, "buy", { accepted: true, expectedStars: quote - 1 })).status, 409);

  const miniCheckout = await mini(miniBuyer, "buy", { accepted: true, expectedStars: quote });
  assert.equal(miniCheckout.status, 200);
  const { invoiceUrl } = await miniCheckout.json();
  assert.match(invoiceUrl, /^https:\/\/t\.me\/\$fixture-/);
  const miniInvoice = await call("createInvoiceLink", (params) => invoiceUrl.endsWith(params.payload));
  assertInvoice(miniInvoice);

  await updates(message(botBuyer, { text: "/start" }));
  const welcome = await call("sendPhoto", (params) => String(params.chat_id) === String(botBuyer));
  assert.match(welcome.caption, /Большая закупка/);
  const welcomeButtons = welcome.reply_markup.inline_keyboard.flat();
  assert.equal(welcomeButtons.find((button) => button.web_app).web_app.url, `${origin}/mini`);
  assert(welcomeButtons.some((button) => button.callback_data === "support"));

  await updates(message(botBuyer, { text: "/buy" }));
  const prompt = await call("sendMessage", (params) => String(params.chat_id) === String(botBuyer) && params.reply_markup?.inline_keyboard);
  const callback = prompt.reply_markup.inline_keyboard.flat().find((button) => button.callback_data);
  assert.equal(callback.callback_data, `buy:${quote}`);
  await updates({ callback_query: { id: "fixture-buy", from: buyer(botBuyer), data: callback.callback_data, message: { chat: chat(botBuyer) } } });
  const botInvoice = await call("sendInvoice", (params) => String(params.chat_id) === String(botBuyer));
  assertInvoice(botInvoice, botBuyer);
  assert.notEqual(botInvoice.payload, miniInvoice.payload);

  await updates(checkout(botBuyer, miniInvoice.payload, "wrong-user"), checkout(miniBuyer, miniInvoice.payload, "mini-check"),
    checkout(botBuyer, botInvoice.payload, "bot-check"));
  assert.equal((await call("answerPreCheckoutQuery", (params) => params.pre_checkout_query_id === "wrong-user")).ok, false);
  assert.equal((await call("answerPreCheckoutQuery", (params) => params.pre_checkout_query_id === "mini-check")).ok, true);
  assert.equal((await call("answerPreCheckoutQuery", (params) => params.pre_checkout_query_id === "bot-check")).ok, true);
  assert.equal((await mini(miniBuyer, "download", { id: miniInvoice.payload })).status, 404);

  await updates(payment(miniBuyer, miniInvoice.payload, "mini-charge"), payment(botBuyer, botInvoice.payload, "bot-charge"));
  for (const id of [miniBuyer, botBuyer]) {
    const document = await call("sendDocument", (params) => String(params.chat_id) === String(id));
    assert.equal(document.sha256, originalHash);
  }
  await call("sendMessage", (params) => String(params.chat_id) === String(observer)
    && params.text.startsWith("Оплачен заказ") && params.text.includes(botInvoice.payload));
  assert.equal((await mini(botBuyer, "download", { id: miniInvoice.payload })).status, 404);
  await uploadPdf(newPdf, admin);
  await updates(payment(miniBuyer, miniInvoice.payload, "mini-charge"));
  console.log("Both Telegram purchase entry points delivered the paid PDF to the expected accounts.");
} else if (process.argv[2] === "recover") {
  const response = await mini(miniBuyer, "list");
  assert.equal(response.status, 200);
  const { orders } = await response.json();
  const purchase = orders.find((order) => order.status === "paid");
  assert(purchase);
  const recovered = await mini(miniBuyer, "download", { id: purchase.id });
  assert.equal(recovered.status, 200);
  const { url } = await recovered.json();
  await originalDownload(url);

  await updates(message(botBuyer, { text: "/orders" }));
  const history = await call("sendMessage", (params) => String(params.chat_id) === String(botBuyer) && params.text === "Ваши покупки");
  await originalDownload(history.reply_markup.inline_keyboard[0][0].url);
  const docs = (await telegramCalls()).filter((item) => item.method === "sendDocument");
  assert.deepEqual(docs.map(({ params }) => String(params.chat_id)).sort(), [miniBuyer, botBuyer].map(String).sort());
  assert.equal((await telegramCalls()).filter(({ method }) => method === "setMyProfilePhoto").length, 1);

  await updates(message(miniBuyer, { from: { id: 123, is_bot: true }, refunded_payment: {
    invoice_payload: purchase.id, currency: "XTR", total_amount: quote, telegram_payment_charge_id: "mini-charge",
  } }));
  const refund = await wait(async () => {
    const data = await (await mini(miniBuyer, "list")).json();
    return data.orders?.find((order) => order.id === purchase.id && order.status === "refunded");
  }, "The Stars refund was not saved");
  assert(refund);
  const refunded = await request(new URL(url).pathname + new URL(url).search);
  assert.equal(refunded.status, 403);
  await call("sendMessage", (params) => String(params.chat_id) === String(observer)
    && params.text.startsWith("Возврат по заказу") && params.text.includes(purchase.id));
  const admin = await adminHeaders();
  const removal = await post("/admin", new URLSearchParams({ action: "telegram-admin-remove", telegramId: String(observer) }), admin);
  assert.match(removal.headers.get("location"), /telegram-admin-removed#telegram-admins/);
  await updates(message(observer, { text: "/admin" }));
  await call("sendMessage", (params) => String(params.chat_id) === String(observer) && params.text.startsWith("Доступ к сводке магазина не подключён"));
  console.log("Recreated app and worker found both customers' old PDFs; payment replay sent nothing extra and refund revoked access.");
} else {
  assert.fail("Pass buy or recover");
}

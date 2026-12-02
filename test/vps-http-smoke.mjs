import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const origin = "https://shop.example.test";
const base = "http://127.0.0.1:4328";
const email = "buyer@example.test";
const botSecret = "123:Test_Token";
const original = Buffer.concat([Buffer.from("%PDF-1.7\nHTTP Smoke original\n"), Buffer.alloc(40_000, 32), Buffer.from("\n%%EOF")]);
const replacement = Buffer.from("%PDF-1.7\nHTTP Smoke replacement\n%%EOF");
const fetchPage = (path, params) => fetch(base + path, { signal: AbortSignal.timeout(6000), redirect: "manual", ...params });
const usernameCookie = (response, name) => response.headers.get("set-cookie")?.match(new RegExp(`(?:^|;\\s*)${name}=([\\w.-]+)`))?.[1];
const post = (path, body, cookie, headers = {}) => fetchPage(path, {
  method: "POST", headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...headers }, body,
});

let ready = false;
for (let retry = 0; retry < 40; retry++) {
  if (await fetchPage("/").then((response) => response.ok).catch(() => false)) { ready = true; break; }
  await sleep(250);
}
assert(ready, "Production server did not start");
assert.match(await (await fetchPage("/admin")).text(), /Пароль/);

const login = await post("/admin", new URLSearchParams({ action: "login", password: "fixture-admin-passphrase" }));
assert.equal(login.status, 303);
const adminKey = usernameCookie(login, "zakupka_admin");
assert(adminKey);
const adminCookie = `zakupka_admin=${adminKey}`;

async function uploadPdf(pdf) {
  const form = new FormData();
  form.set("action", "upload");
  form.set("pdf", new Blob([pdf], { type: "application/pdf" }), "book.pdf");
  const response = await post("/admin", form, adminCookie);
  assert.match(response.headers.get("location") || "", /result=saved/);
}

await uploadPdf(original);
const setup = await post("/admin", new URLSearchParams({
  action: "settings", rubles: "1000", starKopeks: "250", emailMode: "link", telegramMode: "file",
  support: "seller@example.test", termsUrl: `${origin}/terms`,
}), adminCookie);
assert.match(setup.headers.get("location") || "", /result=saved/);
assert.match(await (await fetchPage("/")).text(), /Кошелёк ЮMoney/);

const checkout = await post("/api/checkout", new URLSearchParams({ method: "wallet_card", email }));
assert.equal(checkout.status, 200);
const checkoutHtml = await checkout.text();
assert.match(checkoutHtml, /https:\/\/yoomoney\.ru\/quickpay\/confirm/);
const label = checkoutHtml.match(/name="label" value="([^"]+)"/)?.[1];
const buyerKey = usernameCookie(checkout, "zakupka_order");
assert(label && buyerKey);
const download = () => fetchPage(`/api/download?order=${buyerKey}`);
assert.equal((await download()).status, 403);
assert.equal((await fetchPage(`/download?order=${buyerKey}`)).status, 403);
assert.equal((await fetchPage(`/api/download?order=${buyerKey}&manifest=1`)).status, 403);

const id = `smoke-${randomUUID()}`;
const notice = {
  amount: "970.00", codepro: "false", currency: "643", datetime: new Date().toISOString(), label,
  notification_type: "card-incoming", operation_id: id, sender: "", unaccepted: "false", withdraw_amount: "1000.00",
};
const canonical = Object.entries(notice).sort().map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
const sign = createHmac("sha256", "fixture-wallet-hmac").update(canonical).digest("hex");
const payment = await post("/api/payments/yoomoney", new URLSearchParams({ ...notice, sign }));
assert.equal(payment.status, 200);
assert.match(await (await fetchPage(`/order?order=${buyerKey}`)).text(), /Книга ваша/);

await uploadPdf(replacement);
const delivered = await download();
assert.equal(delivered.status, 200);
assert.deepEqual(Buffer.from(await delivered.arrayBuffer()), original);
const readyPage = await fetchPage(`/download?order=${buyerKey}`);
assert.equal(readyPage.status, 200);
assert.match(await readyPage.text(), /download-pdf\.js/);
const manifest = await (await fetchPage(`/api/download?order=${buyerKey}&manifest=1`)).json();
assert.equal(manifest.size, original.length);
assert.equal(manifest.sha256, createHash("sha256").update(original).digest("hex"));
assert(manifest.blockSize < manifest.size);
const block = (ticket, offset, length) => fetchPage("/api/download?" + new URLSearchParams({ ticket, offset, length }));
assert.equal((await block(buyerKey, 0, 100)).status, 403);
assert.equal((await block(manifest.ticket, 0, manifest.blockSize + 1)).status, 416);
const blocks = [];
for (let offset = 0; offset < manifest.size; offset += manifest.blockSize) {
  const length = Math.min(manifest.blockSize, manifest.size - offset);
  const response = await block(manifest.ticket, offset, length);
  assert.equal(response.status, 200);
  blocks.push(Buffer.from(await response.arrayBuffer()));
}
assert.deepEqual(Buffer.concat(blocks), original);
const claim = await post("/api/claim", new URLSearchParams({ order: buyerKey }));
assert.match(claim.headers.get("location") || "", /^https:\/\/t\.me\/DemoZakupkaBot\?start=claim_\w+/);
const manual = await post("/admin", new URLSearchParams({ action: "send", id: label.slice(3), channel: "email", mode: "file" }), adminCookie);
assert.match(manual.headers.get("location") || "", /result=queued/);
assert((await (await fetchPage("/admin", { headers: { Cookie: adminCookie } })).text()).includes(id));

assert.match(await (await fetchPage("/mini")).text(), /telegram-web-app\.js/);
const userId = 925;
const authFields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: userId }) };
const payload = Object.entries(authFields).sort().map(([key, value]) => `${key}=${value}`).join("\n");
const secret = createHmac("sha256", "WebAppData").update(botSecret).digest();
const hash = createHmac("sha256", secret).update(payload).digest("hex");
const initData = new URLSearchParams({ ...authFields, hash });
const miniList = (auth) => post("/api/mini", JSON.stringify({ action: "list", initData: auth.toString() }), null, { "Content-Type": "application/json" });
const miniState = await miniList(initData);
assert.equal(miniState.status, 200);
const price = await miniState.json();
assert.equal(price.stars, 400);
assert.equal(price.rubles, 1000);
assert.deepEqual(price.orders, []);
initData.set("user", JSON.stringify({ id: userId + 1 }));
assert.equal((await miniList(initData)).status, 401);

console.log("Production HTTP smoke passed: admin, YooMoney order, authenticated PDF, file replacement, Telegram claim and signed Mini App.");

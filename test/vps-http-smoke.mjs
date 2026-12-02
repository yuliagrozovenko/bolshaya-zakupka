import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const origin = "https://shop.example.test";
const base = "http://127.0.0.1:4328";
const email = "buyer@example.test";
const botSecret = "123:Test_Token";
const original = Buffer.from("%PDF-1.7\nHTTP Smoke original\n%%EOF");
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
const storefront = await (await fetchPage("/")).text();
assert.match(storefront, /Кошелёк ЮMoney/);
assert.match(storefront, /<meta name="referrer" content="strict-origin"/);
for (const invalidOrigin of ["null", "https://other.example.test"]) {
  const denied = await post("/api/checkout", new URLSearchParams({ method: "wallet_card" }), null, { Origin: invalidOrigin });
  assert.equal(denied.status, 403);
  assert.equal(usernameCookie(denied, "zakupka_order"), undefined);
}

const checkout = await post("/api/checkout", new URLSearchParams({ method: "wallet_card", email }));
assert.equal(checkout.status, 200);
assert.equal(checkout.headers.get("Referrer-Policy"), "strict-origin");
const checkoutHtml = await checkout.text();
assert.match(checkoutHtml, /https:\/\/yoomoney\.ru\/quickpay\/confirm/);
const label = checkoutHtml.match(/name="label" value="([^"]+)"/)?.[1];
const buyerKey = usernameCookie(checkout, "zakupka_order");
assert(label && buyerKey);
const download = () => fetchPage(`/api/download?order=${buyerKey}`);
assert.equal((await download()).status, 403);

const id = `smoke-${randomUUID()}`;
const notice = {
  amount: "970.00", codepro: "false", currency: "643", datetime: new Date().toISOString(), label,
  notification_type: "card-incoming", operation_id: id, sender: "", unaccepted: "false", withdraw_amount: "1000.00",
};
const canonical = Object.entries(notice).sort().map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
const sign = createHmac("sha256", "fixture-wallet-hmac").update(canonical).digest("hex");
const payment = await post("/api/payments/yoomoney", new URLSearchParams({ ...notice, sign }));
assert.equal(payment.status, 200);
const paidPage = await (await fetchPage(`/order?order=${buyerKey}`)).text();
assert.match(paidPage, /Книга ваша/);
assert.match(paidPage, /<meta name="referrer" content="strict-origin"/);

await uploadPdf(replacement);
const delivered = await download();
assert.equal(delivered.status, 200);
assert.deepEqual(Buffer.from(await delivered.arrayBuffer()), original);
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

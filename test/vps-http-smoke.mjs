import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { exportDates } from "../server/marketing.mjs";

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
const viewAdmin = async (tab) => (await fetchPage(`/admin?tab=${tab}`, { headers: { Cookie: adminCookie } })).text();
const adminSections = (markup) => Array.from(markup.matchAll(/<section class="admin-page[^"]*" id="([^"]+)"/g), (match) => match[1]);
for (const tab of ["orders", "payments", "messages", "delivery", "audit", "billing", "yoomoney", "yookassa", "stars",
  "book-file", "terms", "config", "email", "telegram-admins", "proxy", "marketing"]) {
  assert.deepEqual(adminSections(await viewAdmin(tab)), [tab]);
}
assert.deepEqual(adminSections(await viewAdmin("unknown")), ["orders"]);
const retiredGuide = await fetchPage("/admin?tab=payment-help", { headers: { Cookie: adminCookie } });
assert.equal(retiredGuide.headers.get("location"), "/admin?tab=billing");
const moneyGuide = await viewAdmin("yoomoney");
const kassaGuide = await viewAdmin("yookassa");
const starsGuide = await viewAdmin("stars");
assert(moneyGuide.includes(`${origin}/api/payments/yoomoney`) && moneyGuide.includes("yoomoney.ru/transfer/myservices/http-notification"));
assert(kassaGuide.includes(`${origin}/api/payments/yookassa`) && kassaGuide.includes("payment.succeeded"));
assert(starsGuide.includes("https://t.me/BotFather"));
assert.equal((await fetchPage("/admin?updates=1&tab=messages")).status, 401);
assert.equal((await fetchPage("/terms")).status, 404);
assert.equal((await fetchPage("/admin/terms")).headers.get("location"), "/admin");
const draft = await fetchPage("/admin/terms", { headers: { Cookie: adminCookie } });
assert.equal(draft.status, 200);
assert.match(await draft.text(), /Предпросмотр для продавца/);

const invalidTerms = await post("/admin", new URLSearchParams({ action: "sale-terms", publishTerms: "1" }), adminCookie);
assert.match(invalidTerms.headers.get("location") || "", /result=terms-invalid#terms/);
const sellerDetails = { action: "sale-terms", sellerName: "Иванова Анна Петровна", sellerContact: "seller@example.test" };
const saveDraft = await post("/admin", new URLSearchParams(sellerDetails), adminCookie);
assert.match(saveDraft.headers.get("location") || "", /result=saved#terms/);
assert.equal((await fetchPage("/terms")).status, 404);
const publishTerms = await post("/admin", new URLSearchParams({ ...sellerDetails, publishTerms: "1" }), adminCookie);
assert.match(publishTerms.headers.get("location") || "", /result=saved#terms/);
const publicTerms = await fetchPage("/terms");
assert.equal(publicTerms.status, 200);
const termsHtml = await publicTerms.text();
assert.match(termsHtml, /Публичная оферта/);
assert.match(termsHtml, /Рецепты заготовок из творога, курицы, говядины и фарша/);
assert.match(termsHtml, /href="mailto:seller@example.test"/);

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
  support: "seller@example.test", termsUrl: `${origin}/external-terms`,
}), adminCookie);
assert.match(setup.headers.get("location") || "", /result=saved/);
const storefront = await (await fetchPage("/")).text();
assert.match(storefront, /Кошелёк ЮMoney/);
assert.match(storefront, /href="https:\/\/shop\.example\.test\/terms">условия покупки/);
assert.match(storefront, /<meta name="referrer" content="strict-origin"/);
const taggedLanding = await (await fetchPage("/?utm_source=yandex&yclid=123456")).text();
assert.match(taggedLanding, /rel="canonical" href="https:\/\/shop\.example\.test\//);
assert.match(taggedLanding, /name="robots" content="index, follow"/);
assert.match(taggedLanding, /"price":1000,"priceCurrency":"RUB"/);
assert.match(taggedLanding, /property="og:image" content="https:\/\/shop\.example\.test\/media\/share-book\.jpg"/);
assert.match(await (await fetchPage("/robots.txt")).text(), /Sitemap: https:\/\/shop\.example\.test\/sitemap\.xml/);
assert.deepEqual([...(await (await fetchPage("/sitemap.xml")).text()).matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]), [`${origin}/`]);
assert.match(await (await fetchPage("/recover")).text(), /name="robots" content="noindex, nofollow"/);
assert.equal((await fetchPage("/mini")).headers.get("x-robots-tag"), "noindex, nofollow");
assert(!storefront.includes("data-metrika"));
const counter = "12345678";
const marketing = await post("/admin", new URLSearchParams({
  action: "marketing", counter, yandex: "yandex-verification-code", google: "google-verification-code",
  policyUrl: `${origin}/privacy`,
}), adminCookie);
assert.match(marketing.headers.get("location") || "", /result=saved#marketing/);
const tracked = await (await fetchPage("/")).text();
assert.match(tracked, /data-metrika="12345678"/);
assert.match(tracked, /name="yandex-verification" content="yandex-verification-code"/);
assert.match(tracked, /name="google-site-verification" content="google-verification-code"/);
for (const invalidOrigin of ["null", "https://other.example.test"]) {
  const denied = await post("/api/checkout", new URLSearchParams({ method: "wallet_card" }), null, { Origin: invalidOrigin });
  assert.equal(denied.status, 403);
  assert.equal(usernameCookie(denied, "zakupka_order"), undefined);
}

const checkout = await post("/api/checkout", new URLSearchParams({
  method: "wallet_card", email, advertising: JSON.stringify({
    counter, clientId: "123456789", yclid: "987654321", utm_source: "yandex", utm_campaign: "book_search",
  }),
}));
assert.equal(checkout.status, 303);
assert.equal(checkout.headers.get("Referrer-Policy"), "strict-origin");
const buyerKey = usernameCookie(checkout, "zakupka_order");
assert(buyerKey);
const checkoutPath = checkout.headers.get("location");
assert.equal(checkoutPath, `/checkout?order=${buyerKey}&method=wallet_card`);
const formPage = await fetchPage(checkoutPath);
assert.equal(formPage.status, 200);
assert.equal(formPage.headers.get("Referrer-Policy"), "strict-origin");
const checkoutHtml = await formPage.text();
assert.match(checkoutHtml, /https:\/\/yoomoney\.ru\/quickpay\/confirm/);
const label = checkoutHtml.match(/name="label" value="([^"]+)"/)?.[1];
assert(label);
assert.equal(await (await fetchPage(checkoutPath)).text(), checkoutHtml);
const paymentForm = { action: "payment-yoomoney", revision: "", moneyEnabled: "1",
  wallet: "410011234567891", moneySecret: "replacement-wallet-test-secret" };
const saveMoney = (values) => post("/admin", new URLSearchParams(values), adminCookie);
assert.match((await saveMoney({ ...paymentForm, moneySecret: "" })).headers.get("location"), /money-required/);
assert.match((await saveMoney(paymentForm)).headers.get("location"), /result=saved/);
assert.match((await saveMoney(paymentForm)).headers.get("location"), /payment-conflict/);
const billing = await viewAdmin("yoomoney");
assert(!billing.includes(paymentForm.moneySecret) && !billing.includes("fixture-wallet-hmac"));
const revision = billing.match(/name="revision" value="(\d+)"/)?.[1];
assert(revision);
const newCheckout = await post("/api/checkout", new URLSearchParams({ method: "wallet_card" }));
const newCheckoutPath = newCheckout.headers.get("location");
assert.match(await (await fetchPage(newCheckoutPath)).text(), /name="receiver" value="410011234567891"/);
assert.match((await saveMoney({ action: paymentForm.action, revision, wallet: paymentForm.wallet })).headers.get("location"), /result=saved/);
assert.match(await (await fetchPage(newCheckoutPath)).text(), /name="receiver" value="410011234567891"/);
assert.equal(await (await fetchPage(checkoutPath)).text(), checkoutHtml);
const disabledPage = await viewAdmin("yoomoney");
const disabledRevision = disabledPage.match(/name="revision" value="(\d+)"/)?.[1];
assert.match((await saveMoney({ ...paymentForm, revision: disabledRevision, moneySecret: "" })).headers.get("location"), /result=saved/);
assert.equal((await fetchPage("/api/checkout")).headers.get("location"), "/order");
const download = () => fetchPage(`/api/download?order=${buyerKey}`);
assert.equal((await download()).status, 403);
const conversions = (cookie = adminCookie) => post("/admin",
  new URLSearchParams({ action: "conversions", day: exportDates().last }), cookie);
const emptyCsv = "ClientId,Yclid,Target,DateTime,Price,Currency\r\n";
assert.equal(await (await conversions()).text(), emptyCsv);

const id = `smoke-${randomUUID()}`;
const notice = {
  amount: "970.00", codepro: "false", currency: "643", datetime: new Date().toISOString(), label,
  notification_type: "card-incoming", operation_id: id, sender: "", unaccepted: "false", withdraw_amount: "1000.00",
};
const canonical = Object.entries(notice).sort().map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
const sign = createHmac("sha256", "fixture-wallet-hmac").update(canonical).digest("hex");
const wrongSign = createHmac("sha256", paymentForm.moneySecret).update(canonical).digest("hex");
assert.equal((await post("/api/payments/yoomoney", new URLSearchParams({ ...notice, sign: wrongSign }))).status, 403);
const payment = await post("/api/payments/yoomoney", new URLSearchParams({ ...notice, sign }));
assert.equal(payment.status, 200);
const exported = await conversions();
assert.match(exported.headers.get("content-disposition"), /^attachment; filename="metrika-/);
assert.match(await exported.text(), /^ClientId,Yclid,Target,DateTime,Price,Currency\r\n123456789,987654321,book_purchase,\d+,1000\.00,RUB\r\n$/);
assert.equal((await conversions("bogus=1")).status, 401);
const paidPage = await (await fetchPage(`/order?order=${buyerKey}`)).text();
assert.match(paidPage, /Книга ваша/);
assert.match(paidPage, /<meta name="referrer" content="strict-origin"/);
assert.equal((await fetchPage(checkoutPath)).headers.get("location"), `/order?order=${buyerKey}&method=wallet_card`);

await uploadPdf(replacement);
const delivered = await download();
assert.equal(delivered.status, 200);
assert.deepEqual(Buffer.from(await delivered.arrayBuffer()), original);
const claim = await post("/api/claim", new URLSearchParams({ order: buyerKey }));
assert.match(claim.headers.get("location") || "", /^https:\/\/t\.me\/DemoZakupkaBot\?start=claim_\w+/);
const manual = await post("/admin", new URLSearchParams({ action: "send", id: label.slice(3), channel: "email", mode: "file" }), adminCookie);
assert.match(manual.headers.get("location") || "", /result=queued/);
assert((await viewAdmin("payments")).includes(id));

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
assert.equal(price.termsUrl, `${origin}/terms`);
assert.deepEqual(price.orders, []);
assert.equal(price.emailReady, false);

const smtpPassword = "fixture%secret@smtp";
const mailSetup = await post("/admin", new URLSearchParams({
  action: "mail", smtpEnabled: "1", smtpHost: "smtp.example.test", smtpPort: "465", smtpTls: "tls",
  smtpUser: "seller@example.test", smtpFrom: "seller@example.test", smtpPassword,
  emailSubject: "Ваша покупка", emailBody: "Вот ссылка на книгу.\r\n{link}",
}), adminCookie);
assert.match(mailSetup.headers.get("location") || "", /result=saved#email/);
const mailAdmin = await viewAdmin("email");
assert.match(mailAdmin, /Ваша покупка/);
assert(!mailAdmin.includes(smtpPassword));
assert.match(await (await fetchPage("/")).text(), /Email для доставки книги \(по желанию\)/);
assert.equal((await (await miniList(initData)).json()).emailReady, true);
assert.match((await post("/admin", new URLSearchParams({ action: "mail" }), adminCookie)).headers.get("location") || "", /result=saved/);
initData.set("user", JSON.stringify({ id: userId + 1 }));
assert.equal((await miniList(initData)).status, 401);

console.log("Production HTTP smoke passed: admin, YooMoney order, authenticated PDF, file replacement, Telegram claim and signed Mini App.");

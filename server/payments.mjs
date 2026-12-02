import { createHmac } from "node:crypto";
import { equal, parsedParams } from "./security.mjs";
import { orderIdValid } from "./store.mjs";
import { paymentConfig } from "./payment-settings.mjs";

const yooKassaBase = "https://api.yookassa.ru/v3/payments";
export const yooMoneyForm = "https://yoomoney.ru/quickpay/confirm";
export const title = "Большая закупка";
const description = "Электронная книга «Большая закупка» (PDF)";

export function webMethods(config, settings) {
  if (!settings.fileId || !config.origin.startsWith("https://")) return [];
  const methods = [];
  if (config.yooMoneyEnabled !== false && /^\d{10,20}$/.test(config.yooMoneyWallet || "") && config.yooMoneySecret) {
    methods.push({ name: "wallet", label: "Кошелёк ЮMoney" }, { name: "wallet_card", label: "Карта через ЮMoney" });
  }
  const cashReceipt = config.receiptMode === "yookassa" && Number.isInteger(config.receiptVat)
    && config.receiptVat >= 1 && config.receiptVat <= 12 && /^[a-z_]+$/.test(config.receiptSubject || "");
  const cashReady = config.receiptMode === "seller" || cashReceipt
    || (config.yooKassaMode === "test" && !config.receiptMode);
  if (config.yooKassaEnabled !== false && config.yooKassaShopId && config.yooKassaKey && ["test", "live"].includes(config.yooKassaMode) && cashReady) {
    methods.push({ name: "card", label: config.yooKassaMode === "test" ? "Карта через ЮKassa (тест)" : "Карта через ЮKassa" });
  }
  return methods;
}

export function parseRubles(value) {
  if (typeof value !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) return undefined;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export const formatRubles = (kopeks) => (kopeks / 100).toFixed(2);
const encode = (value) => encodeURIComponent(value)
  .replace(/[!'()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase());

export function moneyNotice(raw, secret) {
  if (!secret) return undefined;
  const params = parsedParams(raw);
  if (!params) return undefined;
  const canonical = [...params.keys()].filter((key) => key !== "sign").sort()
    .map((key) => `${key}=${encode(params.get(key))}`).join("&");
  if (!equal(params.get("sign"), createHmac("sha256", secret).update(canonical).digest("hex"))) return undefined;
  if (params.get("test_notification") === "true") return null;

  const label = params.get("label");
  const operation = params.get("operation_id");
  const received = parseRubles(params.get("amount"));
  const amount = parseRubles(params.get("withdraw_amount"));
  if (!label?.startsWith("bz_") || !orderIdValid(label.slice(3)) || !/^[\w-]{1,80}$/.test(operation || "")
      || !["card-incoming", "p2p-incoming"].includes(params.get("notification_type"))
      || params.get("currency") !== "643" || params.get("codepro") !== "false" || params.get("unaccepted") !== "false"
      || !(received > 0) || !(amount >= received)) return null;
  return { provider: "yoomoney", orderId: label.slice(3), externalId: operation, amount, currency: "RUB" };
}

export function moneyFormFields(order, config, token, method) {
  return {
    receiver: config.yooMoneyWallet,
    "quickpay-form": "button",
    paymentType: method === "wallet_card" ? "AC" : "PC",
    sum: formatRubles(order.amount),
    label: `bz_${order.id}`,
    successURL: `${config.origin}/order?order=${token}`,
  };
}

async function yooKassaRequest(config, suffix, init = {}, transport = fetch) {
  const response = await transport(yooKassaBase + suffix, {
    ...init,
    headers: {
      ...init.headers,
      Authorization: "Basic " + Buffer.from(`${config.yooKassaShopId}:${config.yooKassaKey}`).toString("base64"),
    },
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("ЮKassa не подтвердила запрос");
  return response.json();
}

export async function beginKassa(store, config, purchase, token, transport) {
  const amount = { value: formatRubles(purchase.amount), currency: "RUB" };
  const receipt = config.receiptMode === "yookassa" ? {
    receipt: {
      customer: { email: purchase.email },
      items: [{ description, quantity: "1.00", amount, vat_code: config.receiptVat,
        payment_subject: config.receiptSubject, payment_mode: "full_payment", measure: "piece" }],
    },
  } : {};
  const payment = await yooKassaRequest(config, "", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotence-Key": purchase.id },
    body: JSON.stringify({
      amount, capture: true, description, payment_method_data: { type: "bank_card" },
      confirmation: { type: "redirect", return_url: `${config.origin}/order?order=${token}` },
      metadata: { order: purchase.id }, ...receipt,
    }),
  }, transport);
  const target = new URL(payment.confirmation?.confirmation_url || "");
  if (target.protocol !== "https:" || !/(^|\.)(yookassa\.ru|yoomoney\.ru)$/.test(target.hostname)
      || target.username || target.password || !orderIdValid(payment.id) || payment.test !== Boolean(purchase.test)) {
    throw new Error("ЮKassa вернула неожиданный ответ");
  }
  store.storeRemoteId(purchase.id, payment.id);
  return target.href;
}

export async function syncKassa(store, baseConfig, order, transport) {
  if (!order?.remote_id || order.provider !== "yookassa") return;
  const config = paymentConfig(baseConfig, store, order.id);
  if (!config.yooKassaKey || !config.yooKassaShopId) throw new Error("Проверка оплаты недоступна");
  const result = await yooKassaRequest(config, "/" + order.remote_id, {}, transport);
  if (result.id !== order.remote_id || result.metadata?.order !== order.id || result.test !== Boolean(order.test)) return;
  if (result.paid !== true || result.status !== "succeeded") return;
  const amount = parseRubles(result.amount?.value);
  if (amount === undefined || result.amount?.currency !== "RUB") return;
  const hasRefund = (parseRubles(result.refunded_amount?.value) ?? 0) > 0;
  if (hasRefund && order.status === "pending") return;
  store.receivePayment({ orderId: order.id, provider: "yookassa", externalId: order.remote_id, currency: "RUB", amount });
  if (hasRefund) store.refund("yookassa", order.remote_id);
}

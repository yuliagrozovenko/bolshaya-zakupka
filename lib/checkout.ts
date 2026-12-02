import { env } from "cloudflare:workers";

const config = env as Cloudflare.Env;
const api = "https://api.yookassa.ru/v3/payments";
export const bookKey = "books/bolshaya-zakupka.pdf";
export const bookAmount = { value: "1000.00", currency: "RUB" } as const;
export const orderCookie = "zakupka_order";
const product = "bolshaya-zakupka";
const description = "Электронная книга «Большая закупка» (PDF)";

type Payment = {
  id: string;
  status: string;
  paid?: boolean;
  test?: boolean;
  amount?: { value: string; currency: string };
  refunded_amount?: { value: string; currency: string };
  metadata?: { order?: string; product?: string };
  confirmation?: { confirmation_url?: string };
};

type Order = { paymentId: string; mode: "test" | "live" };
type Receipt = { vatCode: number; subject: string };

export function isOrderId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
}

export async function getCheckoutConfig() {
  const mode = config.CHECKOUT_MODE;
  const origin = config.CHECKOUT_ORIGIN;
  const bucket = config.BUCKET;
  const vatCode = Number(config.RECEIPT_VAT_CODE);
  const subject = config.RECEIPT_SUBJECT;
  const receipt: Receipt | undefined =
    config.RECEIPT_MODE === "yookassa" && Number.isInteger(vatCode) && vatCode >= 1 && vatCode <= 12
      && subject && /^[a-z_]+$/.test(subject)
      ? { vatCode, subject }
      : undefined;
  const hasReceiptSetup = config.RECEIPT_MODE === "seller" || Boolean(receipt)
    || (mode === "test" && !config.RECEIPT_MODE);
  const validOrigin = origin && /^https:\/\/[a-z\d.-]+(?::\d+)?$/i.test(origin);
  const ready = Boolean((mode === "test" || mode === "live") && validOrigin && bucket
    && config.YOOKASSA_SHOP_ID && config.YOOKASSA_SECRET_KEY && hasReceiptSetup
    && (mode === "test" || await bucket.head(bookKey).catch(() => null)));
  return { ready, mode, origin, receipt };
}

async function requestPayment(url: string, init?: RequestInit): Promise<Payment> {
  const authorization = btoa(`${config.YOOKASSA_SHOP_ID}:${config.YOOKASSA_SECRET_KEY}`);
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Basic ${authorization}`);
  const response = await fetch(url, {
    ...init,
    headers,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("ЮKassa не подтвердила запрос");
  return response.json() as Promise<Payment>;
}

export async function startOrder(origin: string, mode: Order["mode"], email?: string, receipt?: Receipt) {
  const order = crypto.randomUUID();
  const body = {
    amount: bookAmount,
    capture: true,
    description,
    payment_method_data: { type: "bank_card" },
    confirmation: { type: "redirect", return_url: `${origin}/order?order=${order}` },
    metadata: { order, product },
    ...(receipt && email ? {
      receipt: {
        customer: { email },
        items: [{
          description, quantity: "1.00", amount: bookAmount, vat_code: receipt.vatCode,
          payment_subject: receipt.subject, payment_mode: "full_payment", measure: "piece",
        }],
      },
    } : {}),
  };
  const payment = await requestPayment(api, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotence-Key": order },
    body: JSON.stringify(body),
  });
  const target = new URL(payment.confirmation?.confirmation_url ?? "");
  const knownDomain = /(^|\.)(yookassa\.ru|yoomoney\.ru)$/.test(target.hostname);
  if (target.protocol !== "https:" || !knownDomain || target.username || target.password
      || !isOrderId(payment.id) || payment.test !== (mode === "test")) {
    throw new Error("ЮKassa вернула неожиданный ответ");
  }
  await config.BUCKET!.put(`orders/${order}.json`, JSON.stringify({ paymentId: payment.id, mode }));
  return { order, confirmationUrl: target.href };
}

export async function orderStatus(orderId: string | undefined) {
  if (!isOrderId(orderId) || !config.BUCKET) return "missing";

  try {
    const stored = await config.BUCKET.get(`orders/${orderId}.json`);
    if (!stored) return "missing";
    const order = await stored.json<Order>();
    if (!isOrderId(order.paymentId) || order.mode !== config.CHECKOUT_MODE
        || !config.YOOKASSA_SHOP_ID || !config.YOOKASSA_SECRET_KEY) return "unavailable";
    const payment = await requestPayment(`${api}/${order.paymentId}`);
    if (payment.id !== order.paymentId || payment.metadata?.order !== orderId || payment.metadata?.product !== product
        || payment.amount?.currency !== bookAmount.currency || payment.amount?.value !== bookAmount.value
        || payment.test !== (order.mode === "test")) return "unavailable";
    if (payment.status === "canceled") return "canceled";
    if (payment.status !== "succeeded" || payment.paid !== true) return "pending";
    if (payment.refunded_amount && Number(payment.refunded_amount.value) > 0) return "refunded";
    return order.mode === "test" ? "test-paid" : "paid";
  } catch {
    return "unavailable";
  }
}

export function readonlyHeaders() {
  return {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  };
}

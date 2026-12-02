import { orderIdValid, starsFor, validTelegramId } from "./store.mjs";
import { title } from "./payments.mjs";
import { termsLink } from "./terms.mjs";

export function starsReady(config, settings) {
  return Boolean(settings.telegramPayments !== false && config.telegramToken && (!config.telegramProxyRequired || config.telegramProxies?.trim())
    && settings.fileId && termsLink(config, settings) && starsFor(settings));
}

export function starsInvoice(order) {
  return {
    title,
    description: "Кулинарная книга с рецептами домашних заготовок в PDF.",
    payload: order.id,
    currency: "XTR",
    provider_token: "",
    prices: [{ label: title, amount: order.amount }],
  };
}

export function createStarsInvoice(store, config, id, email = null, expectedAmount = undefined) {
  if (!starsReady(config, store.settings())) throw new Error("Оплата пока недоступна");
  const { order } = store.createOrder({ provider: "stars", telegramId: id, email, test: config.telegramTest, expectedAmount });
  return { order, invoice: starsInvoice(order) };
}

export function starsProof(payment, telegramId) {
  if (!orderIdValid(payment?.invoice_payload) || !validTelegramId(telegramId)
      || payment?.currency !== "XTR" || !Number.isSafeInteger(payment.total_amount) || payment.total_amount <= 0
      || typeof payment.telegram_payment_charge_id !== "string" || !payment.telegram_payment_charge_id
      || payment.telegram_payment_charge_id.length > 240) return undefined;
  return {
    provider: "stars", orderId: payment.invoice_payload, externalId: payment.telegram_payment_charge_id,
    telegramId, amount: payment.total_amount, currency: payment.currency,
  };
}

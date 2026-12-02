import { runtime } from "../../../server/config.mjs";
import { json } from "../../../server/http.mjs";
import { sameOrigin, telegramIdentity } from "../../../server/security.mjs";
import { createStarsInvoice, starsReady } from "../../../server/stars.mjs";
import { StarsQuoteChanged, starsFor, orderIdValid, validEmail } from "../../../server/store.mjs";
import { telegramClient } from "../../../server/telegram.mjs";
import { mailOptions } from "../../../server/mail.mjs";
import { termsContact, termsLink } from "../../../server/terms.mjs";

let telegram: ReturnType<typeof telegramClient> | undefined;

export async function POST(request: Request) {
  const { config, store } = runtime();
  if (!sameOrigin(request, config)) return json({ message: "Недопустимый источник" }, 403);
  const body = await request.json().catch(() => null);
  const user = telegramIdentity(body?.initData, config.telegramToken);
  if (!user) return json({ message: "Откройте приложение через Telegram." }, 401);
  const settings = store.settings();
  const emailReady = Boolean(mailOptions(config, settings));

  if (body.action === "list") {
    const page = body.page ?? 0;
    if (!Number.isSafeInteger(page) || page < 0 || page > 9999) return json({ message: "Страница покупок не найдена." }, 400);
    const { orders, hasMore } = store.telegramOrderPage(user.id, page);
    return json({
      ready: starsReady(config, settings), rubles: settings.rubles, stars: starsFor(settings),
      termsUrl: termsLink(config, settings), support: settings.support || (config.telegramUsername ? "" : termsContact(config, settings)?.text) || "", emailReady,
      page, hasMore, orders: orders.map((order) => ({
        id: order.id, status: order.status, amount: order.amount, currency: order.currency,
        date: order.created_at, hasEmail: Boolean(order.email), test: Boolean(order.test),
      })),
    });
  }
  if (body.action === "buy") {
    if (!starsReady(config, settings)) return json({ message: "Оплата пока недоступна." }, 400);
    if (body.accepted !== true) return json({ message: "Ознакомьтесь с условиями покупки." }, 400);
    if (!Number.isSafeInteger(body.expectedStars) || body.expectedStars !== starsFor(settings)) {
      return json({ message: "Цена обновилась. Проверьте сумму и оформите заказ ещё раз." }, 409);
    }
    if (!store.allow("stars-invoice:" + user.id, 8, 600_000)) return json({ message: "Попробуйте чуть позже." }, 429);
    const email = typeof body.email === "string" ? body.email.trim() : "";
    if (email && (!validEmail(email) || !emailReady)) {
      return json({ message: "Проверьте адрес электронной почты." }, 400);
    }
    try {
      telegram ??= telegramClient(config);
      const { order, invoice } = createStarsInvoice(store, config, user.id, email || null, body.expectedStars);
      const invoiceUrl = await telegram.call("createInvoiceLink", invoice);
      return json({ invoiceUrl, orderId: order.id });
    } catch (error) {
      if (error instanceof StarsQuoteChanged) return json({ message: error.message }, 409);
      return json({ message: "Сейчас Telegram не открыл оплату. Повторите попытку." }, 502);
    }
  }
  const order = orderIdValid(body.id) ? store.order(body.id) : undefined;
  if (!order || order.telegram_id !== user.id || order.status !== "paid") return json({ message: "Покупка не найдена." }, 404);
  if (body.action === "download") {
    return json({ url: `${config.origin}/api/download?order=${store.grant(order.id, "download", 30 * 60_000)}` });
  }
  if (body.action === "email" && emailReady && typeof body.email === "string"
      && store.addEmail(order.id, user.id, body.email.trim())) return json({ message: "Письмо поставлено в очередь." });
  return json({ message: "Не удалось выполнить действие." }, 400);
}

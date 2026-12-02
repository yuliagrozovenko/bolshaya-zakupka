import { createStarsInvoice, starsProof, starsReady } from "./stars.mjs";
import { starsFor, validTelegramId } from "./store.mjs";

export async function handleTelegramUpdate(update, { config, store, telegram }) {
  const info = update.pre_checkout_query;
  if (info) {
    const saved = store.order(info.invoice_payload);
    const allowed = saved && Boolean(saved.test) === config.telegramTest
      && store.approveStars(info.invoice_payload, String(info.from?.id), info.total_amount, info.currency, info.id);
    try {
      await telegram.call("answerPreCheckoutQuery", {
        pre_checkout_query_id: info.id, ok: Boolean(allowed),
        ...(!allowed ? { error_message: "Счёт устарел. Оформите новый заказ." } : {}),
      }, { timeout: 2700, retry: true });
    } catch (error) {
      if (error.code !== 400) throw error;
    }
    return;
  }

  const message = update.message;
  const click = update.callback_query;
  const sender = String((message?.from ?? click?.from)?.id ?? "");
  const chat = message?.chat ?? click?.message?.chat;
  if (!validTelegramId(sender) || chat?.type !== "private" || String(chat.id) !== sender) return;

  const send = (body, keyboard) => store.enqueue({
    channel: "telegram", destination: sender, kind: "message",
    body: JSON.stringify({ text: body, ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}) }),
    dedupe: `reply:${update.update_id}`,
  });
  if (message?.successful_payment) {
    const proof = starsProof(message.successful_payment, sender);
    if (proof && Boolean(store.order(proof.orderId)?.test) === config.telegramTest) {
      const state = store.receivePayment(proof);
      store.logChat(sender, message.message_id, "in", state === "paid" ? "Оплата Telegram Stars" : "Уведомление об оплате");
    }
    return;
  }
  if (message?.refunded_payment) {
    const proof = starsProof(message.refunded_payment, sender);
    const order = proof && store.order(proof.orderId);
    if (order?.telegram_id === sender && order.remote_id === proof.externalId) {
      store.refund("stars", proof.externalId);
      store.logChat(sender, message.message_id, "in", "Возврат Telegram Stars");
    }
    return;
  }

  const settings = store.settings();
  if (click) {
    await telegram.call("answerCallbackQuery", { callback_query_id: click.id }, { timeout: 2500 }).catch(() => undefined);
    if (click.data !== "buy") return;
    if (!starsReady(config, settings)) { send("Оплата пока недоступна."); return; }
    if (!store.allow("stars-invoice:" + sender, 8, 600_000)) { send("Попробуйте оформить заказ позже."); return; }
    const { order, invoice } = createStarsInvoice(store, config, sender);
    store.enqueue({
      orderId: order.id, channel: "telegram", destination: sender, kind: "invoice",
      body: JSON.stringify({ ...invoice, start_parameter: "buy" }), dedupe: `invoice:${update.update_id}`,
    });
    return;
  }

  const text = message?.text?.trim();
  if (!text) {
    if (message?.message_id) store.logChat(sender, message.message_id, "in", "Сообщение с вложением");
    return;
  }
  const [raw, argument] = text.split(/\s+/, 2);
  const command = raw.split("@")[0];
  if (command === "/start" && argument?.startsWith("claim_")) {
    const linked = store.claim(argument.slice(6), sender);
    // Claim capabilities are intentionally omitted from the chat history.
    store.logChat(sender, message.message_id, "in", "Привязка покупки с сайта");
    send(linked ? "Заказ привязан. После оплаты пришлю книгу. Ваши покупки доступны по /orders."
      : "Эта ссылка истекла или заказ уже привязан.");
    return;
  }
  store.logChat(sender, message.message_id, "in", text);
  if (command === "/orders") {
    const orders = store.recentForTelegram(sender).filter((order) => order.status === "paid").slice(0, 10);
    const buttons = orders.map((order, index) => [{ text: order.test ? "Тестовый файл" : `Скачать книгу · ${index + 1}`,
      url: `${config.origin}/api/download?order=${store.grant(order.id, "download", 30 * 86_400_000)}` }]);
    send(orders.length ? "Ваши покупки" : "Подтверждённых покупок пока нет.", buttons.length ? buttons : undefined);
    return;
  }
  if (command === "/terms") { send(settings.termsUrl || "Условия пока не опубликованы."); return; }
  if (command === "/paysupport") {
    send(settings.support ? `Поддержка по оплате: ${settings.support}\nМожете также написать сюда.`
      : "Опишите вопрос об оплате в этом чате.");
    return;
  }
  if (["/start", "/buy", "/menu"].includes(command)) {
    const keyboard = [];
    if (settings.termsUrl && starsReady(config, settings)) keyboard.push(
      [{ text: "Условия покупки", url: settings.termsUrl }],
      [{ text: `Принять условия и купить за ${starsFor(settings)} ⭐`, callback_data: "buy" }],
    );
    if (config.origin.startsWith("https://")) keyboard.push([{ text: "Открыть книгу в Mini App", web_app: { url: `${config.origin}/mini` } }]);
    send(`Электронная книга «Большая закупка».\nВаши покупки доступны по /orders.`, keyboard.length ? keyboard : undefined);
    return;
  }
  send("Сообщение передано продавцу.");
}

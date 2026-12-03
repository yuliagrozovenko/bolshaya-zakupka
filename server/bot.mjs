import { starsInvoice, starsProof, starsReady } from "./stars.mjs";
import { StarsQuoteChanged, starsFor, validEmail, validTelegramId } from "./store.mjs";
import { miniAppUrl } from "./bot-brand.mjs";
import { mailOptions } from "./mail.mjs";
import { termsContact, termsLink } from "./terms.mjs";
import { telegramSalesSummary } from "./telegram-admin.mjs";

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
  if (message?.refunded_payment && chat?.type === "private") {
    const buyer = String(chat.id);
    const proof = starsProof(message.refunded_payment, buyer);
    const order = proof && store.order(proof.orderId);
    if (order?.telegram_id === buyer && order.remote_id === proof.externalId && order.amount === proof.amount
        && Boolean(order.test) === config.telegramTest && store.refund("stars", proof.externalId)) {
      store.logChat(buyer, message.message_id, "in", "Возврат Telegram Stars");
    }
    return;
  }
  if (!validTelegramId(sender) || chat?.type !== "private" || String(chat.id) !== sender) return;

  const send = (body, keyboard, kind = "message") => store.enqueue({
    channel: "telegram", destination: sender, kind,
    body: JSON.stringify({ text: body, ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}) }),
    dedupe: `reply:${update.update_id}`,
  });
  const sendOrders = (page) => {
    const { orders, hasMore } = store.telegramOrderPage(sender, page, true);
    const keyboard = orders.map((order, index) => [{ text: order.test ? "Тестовый файл" : `Скачать книгу · ${page * 10 + index + 1}`,
      url: `${config.origin}/api/download?order=${store.grant(order.id, "download", 30 * 86_400_000)}` }]);
    const navigation = [];
    if (page > 0) navigation.push({ text: "Новее", callback_data: `orders:${page - 1}` });
    if (hasMore) navigation.push({ text: "Раньше", callback_data: `orders:${page + 1}` });
    if (navigation.length) keyboard.push(navigation);
    send(orders.length ? "Ваши покупки" : "На этой странице покупок пока нет.", keyboard.length ? keyboard : undefined);
  };
  if (message?.successful_payment) {
    const proof = starsProof(message.successful_payment, sender);
    if (proof && Boolean(store.order(proof.orderId)?.test) === config.telegramTest) {
      const state = store.receivePayment(proof);
      store.logChat(sender, message.message_id, "in", state === "paid" ? "Оплата Telegram Stars" : "Уведомление об оплате");
    }
    return;
  }
  const settings = store.settings();
  const terms = termsLink(config, settings);
  const support = settings.support || termsContact(config, settings)?.text;
  const sendSupport = () => {
    store.clearEmailDraft(sender);
    const contact = support && support.toLowerCase() !== `@${config.telegramUsername}`.toLowerCase()
      ? `\nДругой способ связи: ${support}` : "";
    send("Напишите вопрос о книге, оплате или скачивании. Продавец ответит в этом чате. Если у вас есть номер заказа, укажите его." + contact);
  };
  const skipEmail = (id) => [[{ text: "Без email", callback_data: `skip-email:${id}` }]];
  const queueInvoice = (amount, email = null, draftId = null) => {
    if (!starsReady(config, settings)) { send("Оплата пока недоступна."); return; }
    try {
      store.queueStarsInvoice({
        telegramId: sender, test: config.telegramTest, expectedAmount: amount, updateId: update.update_id, email, draftId,
        invoiceFor: (order) => ({ ...starsInvoice(order), start_parameter: "buy" }),
      });
    } catch (error) {
      if (!(error instanceof StarsQuoteChanged)) throw error;
      send(`${error.message} Откройте /buy.`);
    }
  };
  if (store.hasInvoice(update.update_id)) return;
  if (click) {
    await telegram.call("answerCallbackQuery", { callback_query_id: click.id }, { timeout: 2500 }).catch(() => undefined);
    const history = /^orders:(\d{1,4})$/.exec(click.data ?? "");
    if (history) { sendOrders(Number(history[1])); return; }
    if (click.data === "support") { sendSupport(); return; }
    if (click.data === "buy") { send("Актуальная цена доступна по /buy."); return; }
    const skip = /^skip-email:([A-Za-z0-9_-]{32})$/.exec(click.data ?? "");
    if (skip) {
      const draft = store.emailDraft(sender);
      if (draft?.id === skip[1]) queueInvoice(draft.stars, null, draft.id);
      else send("Эта кнопка устарела. Чтобы начать покупку заново, откройте /buy.");
      return;
    }
    const quote = /^buy:([1-9]\d{0,4})$/.exec(click.data ?? "");
    if (!quote) return;
    if (!starsReady(config, settings)) { send("Оплата пока недоступна."); return; }
    const amount = Number(quote[1]);
    if (amount !== starsFor(settings)) { send(`${new StarsQuoteChanged().message} Откройте /buy.`); return; }
    if (!store.allow("stars-invoice:" + sender, 8, 600_000)) { send("Попробуйте оформить заказ позже."); return; }
    if (mailOptions(config, settings)) {
      store.promptForEmail({
        telegramId: sender, stars: amount, updateId: update.update_id,
        prompt: (id) => ({ text: "Пришлите email, если хотите получить книгу и на почту. Можно продолжить без email.",
          reply_markup: { inline_keyboard: skipEmail(id) } }),
      });
    } else {
      queueInvoice(amount);
    }
    return;
  }

  const text = message?.text?.trim();
  if (!text) {
    if (message?.message_id) {
      const caption = message.caption?.trim();
      store.logSupportMessage(sender, message.message_id, caption ? `Вложение: ${caption}` : "Сообщение с вложением");
    }
    return;
  }
  const [raw, argument] = text.split(/\s+/, 2);
  const command = raw.split("@")[0];
  if (command === "/myid") { send(`Ваш Telegram ID: ${sender}`); return; }
  if (command === "/admin" || command === "/inbox") {
    if (store.isTelegramAdmin(sender)) {
      const unread = store.supportUnread();
      if (command === "/inbox") {
        const latest = store.newestSupport().map(({ preview }) => preview);
        const text = unread
          ? `Непрочитанных сообщений: ${unread}\n\n${latest.join("\n\n")}`
          : "Непрочитанных сообщений в поддержке нет.";
        store.queueAdminNotice(sender, `inbox:${update.update_id}`, text, "#messages");
      } else {
        const summary = telegramSalesSummary(store.telegramSales()) + `\n\nНепрочитанных сообщений: ${unread} · /inbox`;
        store.queueAdminNotice(sender, `summary:${update.update_id}`, summary, "#orders");
      }
    } else {
      send("Доступ к сводке магазина не подключён. Команда /myid покажет ваш Telegram ID.");
    }
    return;
  }
  if (command === "/support" || command === "/paysupport" || (command === "/start" && argument === "support")) {
    store.logChat(sender, message.message_id, "in", "Открыта поддержка");
    sendSupport();
    return;
  }
  const draft = !text.startsWith("/") && store.emailDraft(sender);
  if (draft && (validEmail(text) || /^\S*@\S*$/.test(text))) {
    if (!mailOptions(config, settings)) {
      send("Доставка по email сейчас недоступна. Книга придёт в Telegram.", skipEmail(draft.id));
    } else if (validEmail(text)) {
      store.logChat(sender, message.message_id, "in", "Указан email для доставки");
      queueInvoice(draft.stars, text, draft.id);
    } else {
      send("Проверьте адрес электронной почты или продолжите без email.", skipEmail(draft.id));
    }
    return;
  }
  if (command === "/start" && argument?.startsWith("claim_")) {
    const linked = store.claim(argument.slice(6), sender);
    // Claim capabilities are intentionally omitted from the chat history.
    store.logChat(sender, message.message_id, "in", "Привязка покупки с сайта");
    send(linked ? "Заказ привязан. После оплаты пришлю книгу. Ваши покупки доступны по /orders."
      : "Эта ссылка истекла или заказ уже привязан.");
    return;
  }
  if (["/orders", "/terms", "/start", "/buy", "/menu"].includes(command)) {
    store.logChat(sender, message.message_id, "in", text);
  }
  if (command === "/orders") { sendOrders(0); return; }
  if (command === "/terms") { send(terms || "Условия пока не опубликованы."); return; }
  if (["/start", "/buy", "/menu"].includes(command)) {
    const keyboard = [];
    const price = starsFor(settings);
    const selling = starsReady(config, settings);
    if (selling) keyboard.push(
      [{ text: "Условия покупки", url: terms }],
      [{ text: `Принять условия и купить за ${price} Stars`, callback_data: `buy:${price}` }],
    );
    const url = miniAppUrl(config.origin);
    if (url) keyboard.push([{ text: "Открыть книгу", web_app: { url } }]);
    keyboard.push([
      { text: "Мои покупки", callback_data: "orders:0" },
      { text: "Поддержка", callback_data: "support" },
    ]);
    const intro = "«Большая закупка» — PDF-книга с меню, списком покупок и рецептами домашних заготовок на 2–3 недели.";
    const status = command === "/buy" && !selling ? "\n\nОплата пока недоступна." : "";
    send(intro + status, keyboard, command === "/start" ? "welcome" : "message");
    return;
  }
  store.logSupportMessage(sender, message.message_id, text);
  send("Сообщение передано продавцу. Ответ придёт в этот чат.");
}

export async function handleTelegramBatch(updates, context, running = () => true) {
  // Telegram waits only 10 seconds for checkout answers. Start them before
  // handling ordinary messages, then advance the polling offset in order.
  const answers = new Map(updates.filter((update) => update.pre_checkout_query).map((update) => [
    update.update_id, handleTelegramUpdate(update, context).then(() => null, (error) => error),
  ]));
  try {
    for (const update of updates) {
      if (!running()) break;
      if (update.pre_checkout_query) {
        const error = await answers.get(update.update_id);
        if (error) throw error;
      } else {
        await handleTelegramUpdate(update, context);
      }
      context.store.setCursor(update.update_id + 1);
    }
  } finally {
    await Promise.all(answers.values());
  }
}

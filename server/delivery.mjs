import { readFile } from "node:fs/promises";
import nodemailer from "nodemailer";
import { pdfPath } from "./files.mjs";
import { syncKassa } from "./payments.mjs";
import { welcomeImage } from "./bot-brand.mjs";
import { bookEmail, mailOptions } from "./mail.mjs";
import { adminUrl, tabForSection } from "../public/admin-routes.js";

const day = 86_400_000;

export function deliveryWorker({ store, config, telegram, smtp }) {
  let transport;
  const mailTransport = (options) => {
    if (smtp) return smtp;
    if (transport?.url === options.url) return transport.mailer;
    const url = new URL(options.url);
    for (const [option, limit] of Object.entries({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 })) {
      url.searchParams.set(option, String(limit));
    }
    transport?.mailer.close();
    transport = { url: options.url, mailer: nodemailer.createTransport(url.href) };
    return transport.mailer;
  };
  const bookLink = (id, kind, duration) => {
    const token = store.grant(id, kind, duration);
    return `${config.origin}${kind === "buyer" ? "/order" : "/api/download"}?order=${token}`;
  };
  const mail = (options, job, subject, text, attachments = []) =>
    mailTransport(options).sendMail({ from: options.from, to: job.destination, subject, text, attachments,
      signal: AbortSignal.timeout(55_000),
      messageId: `<${job.id}@${new URL(config.origin).hostname}>` });

  return async function deliverOne(channel) {
    const settings = channel !== "telegram" ? store.settings() : undefined;
    const options = settings && (mailOptions(config, settings) || (smtp && config.smtpFrom ? { from: config.smtpFrom } : undefined));
    if (!options && channel === "email") return false;
    const job = store.takeDelivery(channel);
    if (!job) return false;
    try {
      if (job.kind === "admin-notice") {
        if (!store.isTelegramAdmin(job.destination)) {
          store.finishDelivery(job, "Доступ к уведомлениям удалён", true);
          return true;
        }
        if (!telegram) throw new Error("Telegram пока не настроен");
        const { text, page, chat } = JSON.parse(job.body);
        const tab = tabForSection(page?.slice(1)) || "orders";
        const reply_markup = config.origin.startsWith("https:")
          ? { inline_keyboard: [[{ text: chat ? "Открыть чат в админке" : "Открыть панель продавца",
            url: config.origin + adminUrl(tab, chat ? { chat } : {}) }]] }
          : undefined;
        await telegram.call("sendMessage", { text, chat_id: job.destination, reply_markup });
      } else if (job.kind === "support") {
        if (!telegram) throw new Error("Telegram пока не настроен");
        const { text } = JSON.parse(job.body);
        const sent = await telegram.call("sendMessage", { text, chat_id: job.destination });
        store.finishSupportReply(job, sent.message_id, text);
        return true;
      } else if (job.kind === "message" || job.kind === "invoice") {
        if (!telegram) throw new Error("Telegram пока не настроен");
        const body = JSON.parse(job.body);
        const sent = await telegram.call(job.kind === "message" ? "sendMessage" : "sendInvoice",
          { ...body, chat_id: job.destination });
        store.logChat(job.destination, sent.message_id, "out", job.kind === "invoice" ? "Счёт Telegram Stars" : body.text);
      } else if (job.kind === "welcome") {
        if (!telegram) throw new Error("Telegram пока не настроен");
        const { text, ...markup } = JSON.parse(job.body);
        const chat_id = job.destination;
        const bytes = await readFile(welcomeImage).catch(() => undefined);
        const rendered = bytes && await telegram.call("sendPhoto", { chat_id, caption: text, ...markup }, {
          attachment: { field: "photo", filename: "telegram-welcome.jpg", type: "image/jpeg", bytes },
        }).catch((error) => {
          if (error.code === 400) return undefined;
          throw error;
        });
        const sent = rendered || await telegram.call("sendMessage", { chat_id, text, ...markup });
        store.logChat(chat_id, sent.message_id, "out", text);
      } else if (job.kind === "recovery") {
        const urls = JSON.parse(job.body).map((id) => store.order(id))
          .filter((order) => order?.email === job.destination && order.status === "paid")
          .map(({ id }) => bookLink(id, "buyer", 90 * day));
        if (urls.length) await mail(options, job, "Ваши заказы «Большая закупка»", urls.join("\n\n"));
      } else if (job.kind === "book") {
        let order = store.order(job.order_id);
        if (order?.provider === "yookassa") {
          await syncKassa(store, config, order);
          order = store.order(job.order_id);
        }
        const owner = job.channel === "email" ? order?.email : order?.telegram_id;
        if (!order || order.status !== "paid" || owner !== job.destination) {
          store.finishDelivery(job, "Доступ покупателя закрыт", true);
          return true;
        }
        const link = bookLink(order.id, job.channel === "email" ? "buyer" : "download", 30 * day);
        const file = store.file(order.file_id);
        const attach = !order.test && job.mode === "file" && file;
        const caption = order.test ? "Тестовая оплата подтверждена." : "Ваша книга «Большая закупка»";
        const message = `${caption}\n${link}`;
        if (job.channel === "email") {
          const letter = bookEmail(settings, link, order.test);
          await mail(options, job, letter.subject, letter.text,
            attach ? [{ filename: file.name, path: pdfPath(store.directory, file.id) }] : []);
        } else {
          if (!telegram) throw new Error("Telegram пока не настроен");
          const sent = attach
            ? await telegram.call("sendDocument", { caption, chat_id: job.destination },
              { attachment: await readFile(pdfPath(store.directory, file.id)), timeout: 50_000 })
            : await telegram.call("sendMessage", { text: message, chat_id: job.destination });
          store.logChat(job.destination, sent.message_id, "out", attach ? "Отправлена книга (PDF)" : "Отправлена ссылка на книгу");
        }
      } else {
        store.finishDelivery(job, "Неизвестный вид доставки", true);
        return true;
      }
      store.finishDelivery(job);
    } catch (error) {
      const code = error?.code;
      const smtpCode = error?.responseCode;
      const refused = job.channel === "email" && smtpCode >= 500 && smtpCode < 600 && smtpCode !== 503;
      const description = code === 403 ? "Покупатель заблокировал бота" : code === 400 ? "Telegram отклонил отправку"
        : smtpCode === 535 ? "Проверьте реквизиты SMTP" : refused ? "Почтовый сервер отклонил письмо"
        : "Временная ошибка доставки";
      const delay = code === 429 && Number.isSafeInteger(error.retryAfter * 1000) && error.retryAfter > 0
        ? error.retryAfter * 1000 : 0;
      store.finishDelivery(job, description, code === 403 || code === 400 || refused, delay);
    }
    return true;
  };
}

import { readFile } from "node:fs/promises";
import nodemailer from "nodemailer";
import { pdfPath } from "./files.mjs";
import { syncKassa } from "./payments.mjs";

const day = 86_400_000;

export function deliveryWorker({ store, config, telegram, smtp }) {
  const mailer = smtp ?? (config.smtpUrl && config.smtpFrom ? nodemailer.createTransport(config.smtpUrl) : undefined);
  const bookLink = (id, kind, duration) => {
    const token = store.grant(id, kind, duration);
    return `${config.origin}${kind === "buyer" ? "/order" : "/api/download"}?order=${token}`;
  };
  const mail = (job, subject, text, attachments = []) => {
    if (!mailer) throw new Error("Почта пока не настроена");
    return mailer.sendMail({ from: config.smtpFrom, to: job.destination, subject, text, attachments,
      messageId: `<${job.id}@${new URL(config.origin).hostname}>` });
  };

  return async function deliverOne() {
    const job = store.takeDelivery();
    if (!job) return false;
    try {
      if (job.kind === "message" || job.kind === "invoice") {
        if (!telegram) throw new Error("Telegram пока не настроен");
        const body = JSON.parse(job.body);
        const sent = await telegram.call(job.kind === "message" ? "sendMessage" : "sendInvoice",
          { ...body, chat_id: job.destination });
        store.logChat(job.destination, sent.message_id, "out", job.kind === "invoice" ? "Счёт Telegram Stars" : body.text);
      } else if (job.kind === "recovery") {
        const urls = JSON.parse(job.body).map((id) => store.order(id))
          .filter((order) => order?.email === job.destination && order.status === "paid")
          .map(({ id }) => bookLink(id, "buyer", 90 * day));
        if (urls.length) await mail(job, "Ваши заказы «Большая закупка»", urls.join("\n\n"));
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
          await mail(job, caption, message, attach ? [{ filename: file.name, path: pdfPath(store.directory, file.id) }] : []);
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
      const description = code === 403 ? "Покупатель заблокировал бота" : code === 400 ? "Telegram отклонил отправку"
        : "Временная ошибка доставки";
      store.finishDelivery(job, description, code === 403 || code === 400);
    }
    return true;
  };
}

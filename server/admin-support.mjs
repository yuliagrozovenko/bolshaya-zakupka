import { randomUUID } from "node:crypto";
import { esc } from "./http.mjs";
import { validTelegramId } from "./store.mjs";
import { adminUrl } from "../public/admin-routes.js";

export function supportUrl(chat, page = 1, inboxPage = 1, threadPage = 1) {
  const query = new URLSearchParams();
  if (chat) query.set("chat", chat);
  if (page > 1) query.set("page", String(page));
  if (inboxPage > 1) query.set("inboxPage", String(inboxPage));
  if (threadPage > 1) query.set("threadPage", String(threadPage));
  return adminUrl("messages", query);
}

const deliveryStates = { queued: "В очереди", running: "Отправляется", sent: "Отправлено", failed: "Не отправлено" };

export function renderTelegramAdmins(store, config, date) {
  const admins = store.telegramAdmins();
  const bot = /^[a-z\d_]{5,32}$/i.test(config.telegramUsername ?? "")
    ? `<a href="https://t.me/${esc(config.telegramUsername)}">боту магазина</a>` : "боту магазина";
  return `
    <p>Администраторы получают уведомления об оплатах, возвратах и новых обращениях. Команда <code>/admin</code> показывает продажи за сутки, а <code>/inbox</code> — непрочитанные обращения.</p>
    <form method="post" class="admin-inline">
      <input type="hidden" name="action" value="telegram-admin-add">
      <label>Telegram ID <input name="telegramId" inputmode="numeric" pattern="[1-9][0-9]{0,15}" maxlength="16" required aria-describedby="telegram-id-hint"></label>
      <button>Добавить администратора</button>
    </form>
    <p class="field-hint" id="telegram-id-hint">Попросите администратора отправить ${bot} команду <code>/myid</code> и прислать вам полученный номер.</p>
    ${admins.length ? `<ul class="admin-telegram-list" aria-label="Подключённые администраторы">${admins.map((id) => {
      const notice = store.adminNoticeStatus(id);
      return `<li><div><strong>Telegram ${esc(id)}</strong>
        ${notice ? `<p class="field-hint" data-state="${esc(notice.state)}">${deliveryStates[notice.state]}
          · ${esc(date(notice.sent_at ?? notice.created_at))}${notice.error ? " · " + esc(notice.error) : ""}</p>` : ""}
        </div><form class="admin-telegram-actions" method="post">
          <input type="hidden" name="telegramId" value="${esc(id)}">
          ${config.telegramToken ? `<button class="secondary" name="action" value="telegram-admin-test" aria-label="Проверить уведомления Telegram ${esc(id)}">Проверить доставку</button>` : ""}
          <button class="secondary" name="action" value="telegram-admin-remove" aria-label="Удалить администратора Telegram ${esc(id)}">Удалить</button>
        </form></li>`;
    }).join("")}</ul>` : '<p class="admin-empty">Добавьте Telegram ID, чтобы получать уведомления от магазина</p>'}`;
}

export function renderSupport(store, config, context) {
  const { page, inboxPage, threadPage, selectedChat, date, feedback } = context;
  const contacts = store.supportContacts(inboxPage);
  const chat = validTelegramId(selectedChat) && store.hasChat(selectedChat) ? selectedChat : contacts[0]?.telegram_id;
  const messages = chat ? store.supportThread(chat, threadPage) : [];
  const visible = messages.slice(0, 30);
  const through = Math.max(0, ...visible.map((item) => item.unread ?? 0));
  const url = (id, inbox = inboxPage, thread = 1) => esc(supportUrl(id, page, inbox, thread));
  return `
    <div class="admin-inbox" data-support-inbox data-chat="${esc(chat)}">
      <nav class="admin-inbox-list" aria-label="Чаты покупателей">
        ${contacts.length ? `<ul>${contacts.slice(0, 10).map((item) => `<li><a href="${url(item.telegram_id)}"
          ${item.telegram_id === chat ? 'aria-current="true"' : ""}>
          <strong>Telegram ${esc(item.telegram_id)}</strong>
          ${item.unread ? `<span class="admin-unread" aria-label="Новых сообщений ${item.unread}">${item.unread}</span>` : ""}
          <small>${esc(item.preview)}</small></a></li>`).join("")}</ul>`
          : '<p class="admin-empty">Покупатели пока не писали в бот</p>'}
        ${inboxPage > 1 || contacts.length > 10 ? `<div class="admin-pages">
          ${inboxPage > 1 ? `<a href="${url(null, inboxPage - 1)}">Новые чаты</a>` : ""}
          ${contacts.length > 10 ? `<a href="${url(null, inboxPage + 1)}">Старые чаты</a>` : ""}</div>` : ""}
      </nav>
      ${chat ? `<div class="admin-inbox-thread">
        <div data-thread-view>
        <header class="admin-thread-heading"><h2>Чат с Telegram ${esc(chat)}</h2><a href="${url(chat, inboxPage, threadPage)}">Обновить</a></header>
        ${threadPage > 1 || messages.length > 30 ? `<div class="admin-pages">
          ${threadPage > 1 ? `<a href="${url(chat, inboxPage, threadPage - 1)}">Новые сообщения</a>` : ""}
          ${messages.length > 30 ? `<a href="${url(chat, inboxPage, threadPage + 1)}">Старые сообщения</a>` : ""}</div>` : ""}
        ${visible.length ? `<ol class="admin-thread" tabindex="0" aria-label="Сообщения в чате"${threadPage === 1 ? " data-latest" : ""}>${visible.reverse().map((item) => `<li data-direction="${esc(item.direction)}"${item.unread ? ' data-unread="true"' : ""}>
          <div><strong>${item.direction === "in" ? "Покупатель" : "Магазин"}</strong><small>${esc(date(item.created_at))}</small>
            ${item.unread ? '<span class="admin-new-message">Новое</span>' : ""}</div>
          <p>${esc(item.body)}</p>
          ${item.state ? `<small data-state="${esc(item.state)}">${esc(deliveryStates[item.state])}${item.error ? " · " + esc(item.error) : ""}</small>` : ""}
        </li>`).join("")}</ol>` : '<p class="admin-empty">В этом чате пока нет сообщений</p>'}
        ${through ? `<form method="post" class="admin-mark-read">
          <input type="hidden" name="action" value="support-read">
          <input type="hidden" name="chat" value="${esc(chat)}">
          <input type="hidden" name="through" value="${through}">
          <input type="hidden" name="inboxPage" value="${inboxPage}">
          <input type="hidden" name="threadPage" value="${threadPage}">
          <button class="secondary">Отметить прочитанным</button>
        </form>` : ""}
        </div>
        <div class="admin-reply" id="reply">${feedback("reply")}
          ${config.telegramToken ? `<form method="post">
            <input type="hidden" name="action" value="reply">
            <input type="hidden" name="chat" value="${esc(chat)}">
            <input type="hidden" name="page" value="${page}">
            <input type="hidden" name="inboxPage" value="${inboxPage}">
            <input type="hidden" name="requestId" value="${randomUUID()}">
            <label>Ответ покупателю<textarea name="text" rows="3" maxlength="2000" required aria-describedby="reply-hint"></textarea>
              <span class="field-hint" id="reply-hint">Бот отправит ответ в открытый чат. Статус появится рядом с сообщением.</span></label>
            <button>Отправить в Telegram</button>
          </form>` : '<p class="field-hint">Подключите бота, чтобы отвечать покупателям</p>'}
        </div></div>` : ""}
    </div>`;
}

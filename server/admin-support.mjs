import { randomUUID } from "node:crypto";
import { esc } from "./http.mjs";
import { validTelegramId } from "./store.mjs";

export function supportUrl(chat, page = 1, inboxPage = 1, threadPage = 1) {
  const query = new URLSearchParams();
  if (chat) query.set("chat", chat);
  if (page > 1) query.set("page", String(page));
  if (inboxPage > 1) query.set("inboxPage", String(inboxPage));
  if (threadPage > 1) query.set("threadPage", String(threadPage));
  return `/admin${query.size ? "?" + query : ""}#messages`;
}

export function renderTelegramAdmins(admins, feedback) {
  return `<section id="telegram-admins" aria-labelledby="telegram-admins-heading">
    <h2 id="telegram-admins-heading">Администраторы в Telegram</h2>
    ${feedback}
    <p>Получают уведомления об оплатах, возвратах и новых сообщениях в поддержку. Команда <code>/admin</code> показывает продажи за последние 24 часа.</p>
    <form method="post" class="admin-inline">
      <input type="hidden" name="action" value="telegram-admin-add">
      <label>Telegram ID <input name="telegramId" inputmode="numeric" pattern="[1-9][0-9]{0,15}" maxlength="16" required aria-describedby="telegram-id-hint"></label>
      <button>Добавить администратора</button>
    </form>
    <p class="field-hint" id="telegram-id-hint">Попросите администратора отправить боту команду <code>/myid</code> и прислать вам полученный номер.</p>
    ${admins.length ? `<ul class="admin-telegram-list" aria-label="Подключённые администраторы">${admins.map((id) =>
      `<li><strong>Telegram ${esc(id)}</strong><form method="post">
        <input type="hidden" name="action" value="telegram-admin-remove">
        <input type="hidden" name="telegramId" value="${esc(id)}">
        <button class="secondary" aria-label="Удалить администратора Telegram ${esc(id)}">Удалить</button>
      </form></li>`).join("")}</ul>` : '<p class="admin-empty">Администраторы ещё не добавлены</p>'}
  </section>`;
}

export function renderSupport(store, config, context) {
  const { page, inboxPage, threadPage, selectedChat, date, feedback } = context;
  const contacts = store.supportContacts(inboxPage);
  const chat = validTelegramId(selectedChat) && store.hasChat(selectedChat) ? selectedChat : contacts[0]?.telegram_id;
  const messages = chat ? store.supportThread(chat, threadPage) : [];
  const url = (id, inbox = inboxPage, thread = 1) => esc(supportUrl(id, page, inbox, thread));
  const states = { queued: "В очереди", running: "Отправляется", failed: "Не отправлено" };
  return `<section id="messages" aria-labelledby="messages-heading">
    <h2 id="messages-heading">Поддержка в Telegram</h2>${feedback("messages")}
    <div class="admin-inbox">
      <nav class="admin-inbox-list" aria-label="Чаты покупателей">
        ${contacts.length ? `<ul>${contacts.slice(0, 10).map((item) => `<li><a href="${url(item.telegram_id)}"
          ${item.telegram_id === chat ? 'aria-current="true"' : ""}>
          <strong>Telegram ${esc(item.telegram_id)}</strong><small>${esc(item.preview)}</small></a></li>`).join("")}</ul>`
          : '<p class="admin-empty">Покупатели пока не писали в бот</p>'}
        ${inboxPage > 1 || contacts.length > 10 ? `<div class="admin-pages">
          ${inboxPage > 1 ? `<a href="${url(null, inboxPage - 1)}">Новые чаты</a>` : ""}
          ${contacts.length > 10 ? `<a href="${url(null, inboxPage + 1)}">Старые чаты</a>` : ""}</div>` : ""}
      </nav>
      ${chat ? `<div class="admin-inbox-thread">
        <header><h3>Чат с Telegram ${esc(chat)}</h3><a href="${url(chat, inboxPage, threadPage)}">Обновить</a></header>
        ${threadPage > 1 || messages.length > 30 ? `<div class="admin-pages">
          ${threadPage > 1 ? `<a href="${url(chat, inboxPage, threadPage - 1)}">Новые сообщения</a>` : ""}
          ${messages.length > 30 ? `<a href="${url(chat, inboxPage, threadPage + 1)}">Старые сообщения</a>` : ""}</div>` : ""}
        ${messages.length ? `<ol class="admin-thread" tabindex="0" aria-label="Сообщения в чате"${threadPage === 1 ? " data-latest" : ""}>${messages.slice(0, 30).reverse().map((item) => `<li data-direction="${esc(item.direction)}">
          <div><strong>${item.direction === "in" ? "Покупатель" : "Магазин"}</strong><small>${esc(date(item.created_at))}</small></div>
          <p>${esc(item.body)}</p>
          ${item.state ? `<small data-state="${esc(item.state)}">${esc(states[item.state])}${item.error ? " · " + esc(item.error) : ""}</small>` : ""}
        </li>`).join("")}</ol>` : '<p class="admin-empty">В этом чате пока нет сообщений</p>'}
        <div class="admin-reply" id="reply">${feedback("reply")}
          ${config.telegramToken ? `<form method="post">
            <input type="hidden" name="action" value="reply">
            <input type="hidden" name="chat" value="${esc(chat)}">
            <input type="hidden" name="page" value="${page}">
            <input type="hidden" name="inboxPage" value="${inboxPage}">
            <input type="hidden" name="requestId" value="${randomUUID()}">
            <label>Ответ покупателю<textarea name="text" rows="3" maxlength="2000" required></textarea></label>
            <button>Отправить в Telegram</button>
          </form>` : '<p class="field-hint">Подключите бота, чтобы отвечать покупателям</p>'}
        </div></div>` : ""}
    </div>
  </section>`;
}

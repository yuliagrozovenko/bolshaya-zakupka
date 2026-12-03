import { randomUUID } from "node:crypto";
import { runtime } from "./config.mjs";
import { maxPdfBytes, uploadPdf } from "./files.mjs";
import { esc, html, json, redirect } from "./http.mjs";
import { adminReady, authorized, equal, privateHeaders, sameOrigin, secure, sessionCookie } from "./security.mjs";
import { orderIdValid, validTelegramId } from "./store.mjs";
import { mailFormValues, mailOptions, parseMailForm } from "./mail.mjs";
import { conversionFile, exportDates, marketingSettings, purchaseGoal } from "./marketing.mjs";
import { parseSaleTerms, termsPublished } from "./terms.mjs";
import { paymentForms } from "./admin-payments.mjs";
import { renderSupport, renderTelegramAdmins, supportUrl } from "./admin-support.mjs";
import { PaymentSettingsError, savePaymentSettings } from "./payment-settings.mjs";
import { activeGroupTab, adminUrl, menuGroups, paymentTabs, tabForSection, tabNames, telegramTabs } from "../public/admin-routes.js";

const dates = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "short", timeStyle: "short", timeZone: "Asia/Novosibirsk",
});
const date = (timestamp) => timestamp ? dates.format(timestamp) : "—";
const statusNames = { pending: "Ожидает оплаты", paid: "Оплачен", refunded: "Возврат", review: "На проверку",
  queued: "В очереди", running: "Отправляется", sent: "Отправлено", failed: "Ошибка" };
const state = (name) => statusNames[name] || name;
const statusCell = (name) => ({ text: state(name), status: name });
const providers = { yoomoney: "ЮMoney", yookassa: "ЮKassa", stars: "Telegram Stars" };
const providerName = (name) => providers[name] || name;
const eventNames = {
  settings_updated: "Настройки обновлены",
  email_settings_updated: "Настройки почты обновлены",
  marketing_settings_updated: "Настройки SEO и рекламы обновлены",
  sale_terms_saved: "Условия покупки обновлены",
  payment_settings_updated: "Платёжные реквизиты обновлены",
  telegram_admin_added: "Добавлен администратор Telegram",
  telegram_admin_removed: "Удалён администратор Telegram",
  file_replaced: "PDF заменён",
  telegram_terms_accepted: "Условия покупки приняты в Telegram",
  payment_refunded: "Возврат платежа",
  delivery_requested: "Запрошена доставка",
  order_reviewed: "Сохранена заметка о заказе",
  admin_reply: "Ответ покупателю",
};
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const action = (value) => hidden("action", value);
const channelLabel = (channel) => channel === "email" ? "Email" : "Telegram";
const price = (amount, currency) => currency === "RUB"
  ? `${(amount / 100).toLocaleString("ru-RU")} ₽`
  : `${amount.toLocaleString("ru-RU")} Stars`;
const modeOptions = (active) => ["link", "file"].map((item) =>
  `<option value="${item}"${active === item ? " selected" : ""}>${item === "link" ? "Ссылка" : "PDF-файл"}</option>`).join("");
const unreadBadge = (unread) =>
  `<span class="admin-unread" data-support-unread aria-label="Новых сообщений ${unread}"${unread ? "" : " hidden"}>${unread}</span>`;
const navLink = ([id, name], current, kind = "page", unread = 0) => `<li><a href="${adminUrl(id)}"${id === current ? ` aria-current="${kind}"` : ""}>${name}
  ${id === "messages" ? unreadBadge(unread) : ""}</a></li>`;
const navigation = (current, group, unread) => `<nav class="admin-nav" aria-label="Разделы панели продавца">${menuGroups.map(([label, links]) =>
  `<div class="admin-nav-group"><p>${label}</p><ul>${links.map((link) =>
    navLink(link, group, group === current ? "page" : "location", unread)).join("")}</ul></div>`).join("")}</nav>`;
const subNavigation = (tabs, current, label) => `<nav class="admin-tabs" aria-label="${label}"><ul>${tabs.map((link) =>
  navLink(link, current)).join("")}</ul></nav>`;
const brand = '<a class="admin-brand" href="/"><img src="/media/icon.png" width="24" height="24" alt="">Большая закупка</a>';
const clientScript = '<script src="/admin-navigation.js" type="module"></script>';
const empty = (text) => `<p class="admin-empty">${text}</p>`;
const settingHint = (id, text) => `<span class="field-hint" id="${id}">${text}</span>`;
const pageNumber = (value) => Math.max(1, Math.min(20_000, Math.floor(Number(value)) || 1));
const feedbackAt = (feedback, id) => feedback?.id === id
  ? `<p class="admin-feedback" role="${feedback.error ? "alert" : "status"}" tabindex="-1">${esc(feedback.text)}</p>`
  : "";

function table(key, labels, rows, emptyText) {
  if (!rows.length) return empty(emptyText);
  return `<table class="admin-table" data-table="${key}" aria-labelledby="${key}-heading" role="table">
    <thead role="rowgroup"><tr role="row">${labels.map((value, col) =>
    `<th scope="col" role="columnheader" data-col="${col}">${esc(value)}</th>`).join("")}</tr></thead>
    <tbody role="rowgroup">${rows.map((row) => `<tr role="row">${row.map((cell, col) => {
    const status = cell?.status;
    const value = cell?.text ?? cell;
    return `<td role="cell" data-col="${col}"${status ? ` data-state="${esc(status)}"` : ""}>
      <span class="admin-cell-label" aria-hidden="true">${esc(labels[col])}</span>
      <span class="admin-cell-value">${esc(value === "" || value == null ? "—" : value)}</span></td>`;
  }).join("")}</tr>`).join("")}</tbody></table>`;
}

function login(error = "", status = 200) {
  return html(`<main class="panel admin-login">${brand}<h1>Панель продавца</h1>
    ${error ? `<p class="admin-feedback" role="alert">${esc(error)}</p>` : ""}
    <form method="post">${action("login")}<label>Пароль<input name="password" type="password" required autocomplete="current-password"></label>
      <button>Войти</button></form></main>${clientScript}`, status);
}

function renderOrder(order, settings, page, feedback) {
  const contact = [order.email, order.telegram_id ? `Telegram ${order.telegram_id}` : ""].filter(Boolean).join(" · ");
  const campaign = order.campaigns && JSON.parse(order.campaigns);
  const source = campaign && [campaign.utm_source, campaign.utm_medium, campaign.utm_campaign].filter(Boolean).join(" / ");
  const id = "order-" + order.id;
  const target = hidden("id", order.id) + hidden("page", page);
  const send = (channel) => `<form method="post" class="admin-inline">${action("send")}${target}${hidden("channel", channel)}
    <label>Формат для ${channelLabel(channel)}<select name="mode" aria-describedby="send-${esc(channel)}-${esc(order.id)}">${modeOptions(settings[channel === "email" ? "emailMode" : "telegramMode"])}</select>
      ${settingHint("send-" + channel + "-" + order.id, "Выберите ссылку на заказ или отправку файла PDF")}</label>
    <button class="secondary">Отправить книгу</button></form>`;
  return `<details class="admin-record" id="${esc(id)}"${feedback?.id === id ? " open" : ""}>
    <summary class="admin-order">
      <span class="admin-order-contact"><strong>${esc(contact || "Без контакта")}</strong><small>${esc(date(order.created_at))}</small></span>
      <span class="admin-order-state" data-state="${esc(order.status)}">${esc(state(order.status))}${order.test ? '<small>Тест</small>' : ""}</span>
      <span class="admin-order-provider">${esc(providerName(order.provider))}</span>
      <strong class="admin-amount">${esc(price(order.amount, order.currency))}</strong>
      <span class="admin-chevron" aria-hidden="true"></span>
    </summary>
    <div class="admin-record-body">${feedbackAt(feedback, id)}
    <dl class="admin-metadata">
      <div><dt>Номер заказа</dt><dd class="admin-code">${esc(order.id)}</dd></div>
      <div><dt>Версия PDF</dt><dd class="admin-code">${esc(order.file_id)}</dd></div>
      ${source ? `<div><dt>Источник рекламы</dt><dd>${esc(source)}</dd></div>` : ""}
    </dl>
    ${order.telegram_id ? `<p><a href="${esc(supportUrl(order.telegram_id, page))}">Открыть чат покупателя</a></p>` : ""}
    ${order.status === "paid" && order.email ? send("email") : ""}
    ${order.status === "paid" && order.telegram_id ? send("telegram") : ""}
    <form method="post">${action("note")}${target}<label>Заметка о заказе
      <textarea name="note" rows="2" maxlength="2000" aria-describedby="note-${esc(order.id)}">${esc(order.note)}</textarea>
      ${settingHint("note-" + order.id, "Внутренняя запись для продавца. Покупатель её не увидит.")}</label><button class="secondary">Сохранить заметку</button>
    </form></div></details>`;
}

const historyTabs = { orders: "orders", payments: "payments", delivery: "deliveries", audit: "audit" };
const longTabs = new Set(["orders", "payments", "messages", "delivery", "audit"]);
const pageTitles = {
  messages: "Поддержка в Telegram", delivery: "История доставки", payments: "История платежей",
  "telegram-admins": "Администраторы в Telegram", proxy: "Прокси Telegram", email: "Почта для отправки книги",
};

function supportView(store, config, page, feedback, params) {
  return renderSupport(store, config, { page, inboxPage: pageNumber(params.get("inboxPage")),
    threadPage: pageNumber(params.get("threadPage")), selectedChat: params.get("chat"), date, feedback: (id) => feedbackAt(feedback, id) });
}

function dashboard(store, config, tab, page, feedback, params) {
  const history = historyTabs[tab] ? store.history(historyTabs[tab], (page - 1) * 50, 51) : [];
  const rows = history.slice(0, 50);
  const settings = store.settings();
  const group = activeGroupTab(tab);
  const unread = store.supportUnread();
  const nav = navigation(tab, group, unread);
  const subNav = group === "billing" ? subNavigation(paymentTabs, tab, "Настройки оплаты")
    : group === "telegram-admins" ? subNavigation(telegramTabs, tab, "Настройки Telegram") : "";
  const views = {
    orders: () => rows.length ? `<div class="admin-records">
        <div class="admin-order-labels" aria-hidden="true"><span>Покупатель и дата</span><span>Статус</span><span>Способ</span><span>Сумма</span></div>
        ${rows.map((order) => renderOrder(order, settings, page, feedback)).join("")}</div>` : empty("Заказов пока нет"),
    payments: () => table("payments", ["Дата", "Способ", "Сумма", "Статус", "Операция", "Заказ"],
      rows.map((item) => [date(item.recorded_at), providerName(item.provider), price(item.amount, item.currency), statusCell(item.status), item.external_id, item.order_id]),
      "Платежей пока нет"),
    messages: () => supportView(store, config, page, feedback, params),
    delivery: () => table("delivery", ["Дата", "Канал", "Получатель", "Статус", "Попытки", "Ошибка"],
      rows.map((item) => [date(item.recorded_at), channelLabel(item.channel), item.destination, statusCell(item.state), item.attempts, item.error]),
      "Отправок пока нет"),
    audit: () => table("audit", ["Дата", "Действие", "Объект"],
      rows.map((item) => [date(item.created_at), eventNames[item.event] || item.event, item.subject]), "Событий пока нет"),
    "telegram-admins": () => renderTelegramAdmins(store, config, date),
    proxy: () => `<p class="admin-setting-hint">Обработчик бота использует эти маршруты для связи с Telegram. Адреса задаются на сервере в переменной <code>TELEGRAM_PROXIES</code>.</p>
      ${table("proxy", ["Маршрут", "Задержка, мс", "Сбоев подряд"],
      (settings.proxyHealth || []).map((proxy) => [proxy.label, proxy.latencyMs, proxy.failures]), "Данных о прокси пока нет")}`,
    config: () => `
      <form method="post">${action("settings")}<div class="fields">
        <label>Формат отправки на email<select name="emailMode" aria-describedby="delivery-email-hint">${modeOptions(settings.emailMode)}</select>
          ${settingHint("delivery-email-hint", `Ссылка ведёт на заказ, а PDF приходит вложением. Для отправки подключите <a href="${adminUrl("email")}">почту</a>.`)}</label>
        <label>Формат отправки в Telegram<select name="telegramMode" aria-describedby="delivery-telegram-hint">${modeOptions(settings.telegramMode)}</select>
          ${settingHint("delivery-telegram-hint", "Выберите, что бот отправит покупателю после оплаты")}</label>
        <label>Контакт поддержки<input name="support" maxlength="200" value="${esc(settings.support)}" aria-describedby="support-contact-hint">
          ${settingHint("support-contact-hint", "Укажите email, @имя в Telegram или HTTPS-ссылку для обращений")}</label>
        <label>Внешняя ссылка на условия<input type="url" name="termsUrl" maxlength="400" value="${esc(settings.termsUrl)}" aria-describedby="terms-url-hint">
          ${settingHint("terms-url-hint", "Введите HTTPS-адрес, если условия опубликованы на отдельном сайте")}</label>
      </div><button>Сохранить настройки</button></form>`,
    email: () => {
      const mail = mailFormValues(config, settings);
      return `
      <p class="field-hint">${mailOptions(config, settings) ? `Адрес отправителя · ${esc(mail.from)}` : "Доставка на email выключена"}</p>
      <p class="admin-setting-hint">Возьмите параметры SMTP в справке вашего почтового сервиса. Включение этих настроек добавляет отправку книги на почту после оплаты.</p>
      <form method="post">${action("mail")}
        <label class="inline"><input name="smtpEnabled" type="checkbox" value="1"${mail.enabled ? " checked" : ""}> Включить отправку по email</label>
        <div class="fields">
          <label>SMTP-сервер<input name="smtpHost" value="${esc(mail.host)}" placeholder="smtp.example.ru" maxlength="253" aria-describedby="smtp-host-hint">
            ${settingHint("smtp-host-hint", "Адрес сервера исходящей почты")}</label>
          <label>Порт<input name="smtpPort" type="number" min="1" max="65535" value="${esc(mail.port)}" aria-describedby="smtp-port-hint">
            ${settingHint("smtp-port-hint", "Номер порта из инструкции провайдера")}</label>
          <label>Шифрование<select name="smtpTls" aria-describedby="smtp-tls-hint"><option value="tls"${mail.tls === "tls" ? " selected" : ""}>TLS</option><option value="starttls"${mail.tls === "starttls" ? " selected" : ""}>STARTTLS</option></select>
            ${settingHint("smtp-tls-hint", "Выберите тип защищённого соединения, указанный для этого порта")}</label>
          <label>Логин<input name="smtpUser" value="${esc(mail.user)}" autocomplete="off" maxlength="254" aria-describedby="smtp-user-hint">
            ${settingHint("smtp-user-hint", "Логин SMTP. Обычно это полный адрес почты.")}</label>
          <label>Пароль приложения<input name="smtpPassword" type="password" autocomplete="new-password" maxlength="512" aria-describedby="smtp-password-hint">
            ${settingHint("smtp-password-hint", mail.hasPassword ? "Пустое поле сохраняет текущий пароль. Новый пароль создаётся в настройках безопасности почты."
              : "Создайте пароль для SMTP в настройках безопасности почтового аккаунта")}</label>
          <label>Адрес отправителя<input name="smtpFrom" type="email" value="${esc(mail.from)}" maxlength="254" aria-describedby="smtp-from-hint">
            ${settingHint("smtp-from-hint", "Подтверждённый у провайдера адрес, который увидит покупатель")}</label>
        </div>
        <label>Тема письма покупателю<input name="emailSubject" value="${esc(mail.subject)}" maxlength="150" aria-describedby="mail-subject-hint">
          ${settingHint("mail-subject-hint", "Название письма, в котором покупатель получит книгу")}</label>
        <label>Текст письма после оплаты<textarea name="emailBody" rows="5" maxlength="4000" aria-describedby="mail-body-hint">${esc(mail.body)}</textarea></label>
        <p class="field-hint" id="mail-body-hint">Вставьте <code>{link}</code> туда, где должна быть ссылка на заказ</p>
        <button>Сохранить настройки почты</button>
      </form>`;
    },
    "book-file": () => {
      const active = settings.fileId ? store.file(settings.fileId) : undefined;
      return `${active ? `<figure class="admin-book">
        <img src="/media/cover.webp" width="72" height="102" alt="Обложка «Большая закупка»" loading="lazy">
        <figcaption><strong>${esc(active.name)}</strong><small>Загружен ${esc(date(active.created_at))}</small></figcaption>
      </figure>` : empty("Файл ещё не загружен")}
      <form method="post" enctype="multipart/form-data">${action("upload")}
        <label>PDF до 20 МБ<input name="pdf" type="file" accept=".pdf,application/pdf" required aria-describedby="book-file-hint">
          ${settingHint("book-file-hint", "Загрузите файл книги для новых заказов. У прежних покупателей сохранится их версия.")}</label>
        <button>${active ? "Заменить файл" : "Загрузить файл"}</button></form>`;
    },
    terms: () => {
      const saleTerms = settings.saleTerms || {};
      return `<p>${termsPublished(config, settings) ? '<a href="/terms">Открыть опубликованные условия</a>' : '<a href="/admin/terms">Открыть черновик условий</a>'}</p>
      <form method="post">${action("sale-terms")}<div class="fields">
        <label>ФИО продавца<input name="sellerName" maxlength="120" value="${esc(saleTerms.name)}" aria-describedby="seller-public">${settingHint("seller-public", "Укажите полное имя продавца. Оно появится в публичных условиях.")}</label>
        <label>ИНН продавца (необязательно)<input name="sellerInn" inputmode="numeric" pattern="[0-9]{12}" maxlength="12" value="${esc(saleTerms.inn)}" aria-describedby="seller-inn-hint">
          ${settingHint("seller-inn-hint", "Скопируйте 12 цифр из реквизитов продавца")}</label>
        <label>Контакт продавца<input name="sellerContact" maxlength="200" value="${esc(saleTerms.contact)}" placeholder="@пользователь или email" aria-describedby="seller-contact-hint">
          ${settingHint("seller-contact-hint", "Публичный адрес для вопросов о заказах и возвратах")}</label>
      </div>
        <p class="field-hint">Если поле пустое, в условиях появится контакт из настроек или ссылка на бота магазина</p>
        <label class="inline"><input name="publishTerms" type="checkbox" value="1"${saleTerms.enabled ? " checked" : ""}> Опубликовать условия на сайте и в Telegram</label>
        <button>Сохранить условия</button>
      </form>`;
    },
    marketing: () => {
      const marketing = settings.marketing || {};
      const exportDays = exportDates();
      return `<form method="post">${action("marketing")}<div class="fields">
        <label>Номер счётчика Яндекс Метрики<input name="counter" inputmode="numeric" pattern="[1-9][0-9]{0,14}" maxlength="15" value="${esc(marketing.counter)}" aria-describedby="metrika-hint">
          ${settingHint("metrika-hint", 'Скопируйте номер счётчика для этого сайта из <a href="https://metrika.yandex.ru/" target="_blank" rel="noopener noreferrer">Яндекс Метрики</a>. Он нужен для аналитики и выгрузки покупок.')}</label>
        <label>Код подтверждения Яндекс Вебмастера<input name="yandex" maxlength="160" value="${esc(marketing.yandex)}" aria-describedby="yandex-verify-hint">
          ${settingHint("yandex-verify-hint", 'Возьмите значение <code>content</code> из метатега подтверждения сайта в <a href="https://webmaster.yandex.ru/" target="_blank" rel="noopener noreferrer">Яндекс Вебмастере</a>.')}</label>
        <label>Код подтверждения Google Search Console<input name="google" maxlength="160" value="${esc(marketing.google)}" aria-describedby="google-verify-hint">
          ${settingHint("google-verify-hint", 'В <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer">Search Console</a> выберите подтверждение через HTML-тег и скопируйте значение <code>content</code>.')}</label>
        <label>Ссылка на политику конфиденциальности<input name="policyUrl" type="url" maxlength="400" value="${esc(marketing.policyUrl)}" aria-describedby="privacy-hint">
          ${settingHint("privacy-hint", "Вставьте публичный HTTPS-адрес политики магазина. Ссылка появится на сайте.")}</label>
      </div><button>Сохранить SEO и рекламу</button></form>
      <p class="admin-links"><a href="/sitemap.xml">Карта сайта</a><span>Цель в Метрике · <code>${purchaseGoal}</code></span></p>
      ${marketing.counter ? `<form method="post" class="admin-inline">${action("conversions")}
        <label>Дата оплаты по Новосибирску<input name="day" type="date" min="${exportDays.first}" max="${exportDays.last}" value="${exportDays.yesterday}" required aria-describedby="export-day-hint">
          ${settingHint("export-day-hint", "Выберите день, за который нужно выгрузить подтверждённые покупки")}</label>
        <button class="secondary">Скачать покупки в CSV</button></form>` : '<p class="field-hint">Укажите номер счётчика, чтобы включить аналитику и выгрузку покупок</p>'}`;
    },
  };
  const title = pageTitles[tab] ?? tabNames[tab];
  const next = history.length > 50;
  const pager = historyTabs[tab] && (page > 1 || next) ? `<nav class="admin-pages admin-history-pages" aria-label="Страницы раздела">
    ${page > 1 ? `<a href="${esc(adminUrl(tab, { page: page - 1 }))}">Новее</a>` : ""}
    <span>Страница ${page}</span>${next ? `<a href="${esc(adminUrl(tab, { page: page + 1 }))}">Старее</a>` : ""}</nav>` : "";
  const content = group === "billing" ? paymentForms(tab, config, store, settings) : views[tab]();

  return html(`<div class="dashboard" data-admin-tab="${tab}">
    <a class="admin-skip" href="#admin-content">К содержанию</a>
    <header class="admin-header"><div>${brand}<span>Панель продавца</span></div>
      <form method="post">${action("logout")}<button class="secondary">Выйти</button></form></header>
    <div class="admin-layout">
      <aside class="admin-rail">${nav}</aside>
      <details class="admin-menu"><summary><span class="admin-menu-label">Разделы панели ${unreadBadge(unread)}</span><span class="admin-chevron" aria-hidden="true"></span></summary>${nav}</details>
      <main class="admin-content" id="admin-content" tabindex="-1">
        <section class="admin-page" id="${tab}" aria-labelledby="${tab}-heading">
          <header class="admin-section-heading"><h1 id="${tab}-heading">${title}</h1>
            ${historyTabs[tab] ? "<p>Время по Новосибирску</p>" : ""}</header>
          ${subNav}
          <div class="admin-page-body${longTabs.has(tab) ? "" : " admin-form-page"}">
            ${feedbackAt(feedback, "")}${feedbackAt(feedback, tab)}
            ${content}
            ${pager}
          </div>
        </section>
      </main>
    </div></div>${clientScript}`);
}

const messages = {
  saved: "Сохранено",
  queued: "Отправка поставлена в очередь",
  invalid: "Проверьте введённые данные",
  "terms-invalid": "Проверьте ФИО продавца и контакт. Если указываете ИНН, введите 12 цифр.",
  upload: "Выберите PDF-файл размером до 20 МБ",
  "money-invalid": "Проверьте номер кошелька и секрет HTTP-уведомлений.",
  "money-required": "Чтобы включить ЮMoney, укажите номер кошелька и секрет HTTP-уведомлений.",
  "kassa-invalid": "Проверьте идентификатор магазина, ключ API и параметры чека.",
  "kassa-required": "Чтобы включить ЮKassa, укажите идентификатор магазина и ключ API для выбранного режима.",
  "kassa-mode": "Проверьте, что ключ соответствует режиму. Для боевого режима выберите, кто выдаёт чек.",
  "payment-conflict": "Настройки уже изменились. Проверьте текущие значения и сохраните ещё раз.",
  "stars-invalid": "Укажите целую цену от 1 до 10 000 Stars или оставьте поле пустым для расчёта из рублей.",
  "reply-invalid": "Введите сообщение длиной от 1 до 2 000 символов.",
  "reply-queued": "Ответ в очереди. Статус обновится в чате.",
  "support-read": "Сообщения отмечены прочитанными",
  "telegram-admin-invalid": "Скопируйте числовой Telegram ID из ответа бота на команду /myid.",
  "telegram-admin-added": "Администратор добавлен.",
  "telegram-admin-removed": "Доступ к уведомлениям удалён.",
  "telegram-admin-test": "Тестовое сообщение в очереди. Обновите страницу, чтобы проверить статус.",
  "telegram-admin-test-invalid": "Подключите бота и добавьте Telegram ID получателя.",
};

export function adminGet(request) {
  const { config, store } = runtime();
  if (!adminReady(config)) return new Response(null, { status: 404, headers: privateHeaders });
  const params = new URL(request.url).searchParams;
  const updates = params.get("updates") === "1";
  if (!authorized(request, config)) return updates ? json({ error: "session" }, 401) : login();
  if (!updates && params.get("tab") === "payment-help") return redirect(adminUrl("billing"));
  const tab = tabForSection(params.get("tab")) || tabForSection(params.get("section")) || (params.has("chat") ? "messages" : "orders");
  const page = pageNumber(params.get("page"));
  if (updates) return json({ unread: store.supportUnread(),
    inbox: tab === "messages" ? supportView(store, config, page, undefined, params) : undefined });
  const result = params.get("result");
  const feedback = Object.hasOwn(messages, result) ? {
    id: params.get("section") || "", text: messages[result],
    error: !["saved", "queued", "reply-queued", "support-read", "telegram-admin-added", "telegram-admin-removed", "telegram-admin-test"].includes(result),
  } : undefined;
  return dashboard(store, config, tab, page, feedback, params);
}

export async function adminPost(request) {
  const { config, store } = runtime();
  if (!adminReady(config)) return new Response(null, { status: 404 });
  if (!sameOrigin(request, config)) return new Response(null, { status: 403 });
  const loggedIn = authorized(request, config);
  const length = Number(request.headers.get("content-length"));
  if (length > (loggedIn ? maxPdfBytes + 65_536 : 16_384)) return new Response(null, { status: 413 });
  if (!loggedIn && !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    return new Response(null, { status: 415 });
  }
  const form = await request.formData().catch(() => null);
  if (!form) return login("Не удалось прочитать форму.", 400);
  const verb = form.get("action");
  const currentParams = new URL(request.url).searchParams;
  const currentTab = tabForSection(currentParams.get("tab"));
  if (!loggedIn) {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
    if (!store.allow("admin:" + ip, 8, 900_000)) return login("Слишком много попыток. Попробуйте позже.", 429);
    if (verb !== "login" || !equal(form.get("password"), config.adminPassword)) return login("Пароль не подошёл.", 401);
    const target = new URLSearchParams();
    for (const key of ["page", "chat", "inboxPage", "threadPage"]) {
      if (currentParams.has(key)) target.set(key, currentParams.get(key));
    }
    const targetTab = currentTab || (target.has("chat") ? "messages" : "orders");
    return redirect(currentTab || target.size ? adminUrl(targetTab, target) : "/admin",
      { "Set-Cookie": sessionCookie(config) });
  }
  const back = (result, section = "") => {
    const page = pageNumber(form.get("page"));
    const params = new URLSearchParams();
    if (page > 1) params.set("page", String(page));
    if (section === "#reply" || section === "#messages") {
      if (validTelegramId(form.get("chat"))) params.set("chat", form.get("chat"));
      const inboxPage = pageNumber(form.get("inboxPage"));
      if (inboxPage > 1) params.set("inboxPage", String(inboxPage));
      const threadPage = pageNumber(form.get("threadPage"));
      if (threadPage > 1) params.set("threadPage", String(threadPage));
    }
    if (section) params.set("section", section.slice(1));
    params.set("result", result);
    const tab = tabForSection(section.slice(1)) || currentTab || "orders";
    return redirect(adminUrl(tab, params) + section);
  };
  const id = form.get("id");
  try {
    if (verb === "logout") return redirect("/admin", {
      "Set-Cookie": `zakupka_admin=; Max-Age=0; Path=/admin; HttpOnly; SameSite=Strict${secure(config)}`,
    });
    if (verb === "mail") {
      try {
        store.saveMail(parseMailForm(form, config, store.settings()));
        return back("saved", "#email");
      } catch {
        return back("invalid", "#email");
      }
    }
    if (verb === "sale-terms") {
      store.saveSaleTerms(parseSaleTerms(form, config, store.settings()));
      return back("saved", "#terms");
    }
    if (verb === "marketing") {
      store.saveMarketing(marketingSettings(form));
      return back("saved", "#marketing");
    }
    if (verb === "conversions") {
      const date = form.get("day");
      const csv = conversionFile(store, store.settings().marketing?.counter, date);
      if (!csv) return back("invalid", "#marketing");
      return new Response(csv, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="metrika-${date}.csv"` } });
    }
    if (verb === "settings") {
      store.updateSettings({ ...(form.has("rubles") ? { rubles: Number(form.get("rubles")) } : {}),
        ...(form.has("starKopeks") ? { starKopeks: Number(form.get("starKopeks")) } : {}),
        support: String(form.get("support") || "").trim(), termsUrl: String(form.get("termsUrl") || "").trim(),
        emailMode: form.get("emailMode"), telegramMode: form.get("telegramMode") });
      return back("saved", "#config");
    }
    if (verb === "payment-price") {
      store.updateSettings({ rubles: Number(form.get("rubles")) });
      return back("saved", "#billing");
    }
    if (verb === "telegram-admin-add" || verb === "telegram-admin-remove") {
      const add = verb === "telegram-admin-add";
      if (!store.setTelegramAdmin(form.get("telegramId"), add)) return back("telegram-admin-invalid", "#telegram-admins");
      return back(add ? "telegram-admin-added" : "telegram-admin-removed", "#telegram-admins");
    }
    if (verb === "telegram-admin-test") {
      return back(config.telegramToken && store.testAdminNotice(form.get("telegramId"))
        ? "telegram-admin-test" : "telegram-admin-test-invalid", "#telegram-admins");
    }
    if (verb === "payment-stars") {
      const fixed = form.get("starsAmount");
      const rate = form.get("starKopeks");
      if ((fixed === null && rate === null) || (fixed !== null && fixed !== "" && !/^[1-9]\d{0,4}$/.test(fixed))
          || (rate !== null && !/^\d{1,6}$/.test(rate))) return back("stars-invalid", "#stars");
      store.updateSettings({ ...(fixed !== null ? { starsAmount: Number(fixed) } : {}),
        ...(rate !== null ? { starKopeks: Number(rate) } : {}), telegramPayments: form.get("starsEnabled") === "1" });
      return back("saved", "#stars");
    }
    if (verb === "payment-yoomoney" || verb === "payment-yookassa") {
      const money = verb === "payment-yoomoney";
      const section = money ? "#yoomoney" : "#yookassa";
      try {
        savePaymentSettings(form, money ? "ЮMoney" : "ЮKassa", config, store);
        return back("saved", section);
      } catch (error) {
        return back(error instanceof PaymentSettingsError ? error.code : "invalid", section);
      }
    }
    if (verb === "upload") {
      const file = form.get("pdf");
      if (!(file instanceof File) || file.size > maxPdfBytes || file.size < 5) return back("upload", "#book-file");
      await uploadPdf(store, file.name, Buffer.from(await file.arrayBuffer()));
      return back("saved", "#book-file");
    }
    if (verb === "note" && orderIdValid(id) && store.noteOrder(id, form.get("note"))) return back("saved", `#order-${id}`);
    if (verb === "send" && orderIdValid(id) && store.sendManually(id, form.get("channel"), form.get("mode"))) {
      return back("queued", `#order-${id}`);
    }
    if (verb === "reply") {
      const chat = form.get("chat");
      const text = String(form.get("text") || "").trim();
      return back(config.telegramToken && store.queueSupportReply(chat, text, form.get("requestId") || randomUUID())
        ? "reply-queued" : "reply-invalid", "#reply");
    }
    if (verb === "support-read") {
      return back(store.markSupportRead(form.get("chat"), Number(form.get("through"))) ? "support-read" : "invalid", "#messages");
    }
    if (verb === "note" || verb === "send") return back("invalid", "#orders");
  } catch {
    const section = { marketing: "#marketing", conversions: "#marketing", upload: "#book-file",
      "sale-terms": "#terms", settings: "#config", "payment-price": "#billing", "payment-stars": "#stars",
      "telegram-admin-add": "#telegram-admins", "telegram-admin-remove": "#telegram-admins", "telegram-admin-test": "#telegram-admins",
      reply: "#reply", "support-read": "#messages", note: "#orders", send: "#orders" }[verb];
    const error = { upload: "upload", "sale-terms": "terms-invalid", "payment-stars": "stars-invalid" }[verb];
    return back(error || "invalid", section);
  }
  return back("invalid");
}

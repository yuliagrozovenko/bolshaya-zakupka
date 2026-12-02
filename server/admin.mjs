import { runtime } from "./config.mjs";
import { maxPdfBytes, uploadPdf } from "./files.mjs";
import { esc, html, redirect } from "./http.mjs";
import { adminReady, authorized, equal, privateHeaders, sameOrigin, secure, sessionCookie } from "./security.mjs";
import { orderIdValid, starsFor, validTelegramId } from "./store.mjs";
import { mailFormValues, mailOptions, parseMailForm } from "./mail.mjs";
import { conversionFile, exportDates, marketingSettings, purchaseGoal } from "./marketing.mjs";
import { parseSaleTerms, termsPublished } from "./terms.mjs";

const date = (timestamp) => timestamp ? new Date(timestamp).toLocaleString("ru-RU") : "—";
const statusNames = { pending: "Ожидает", paid: "Оплачен", refunded: "Возврат", review: "На проверку",
  queued: "В очереди", running: "Отправляется", sent: "Отправлено", failed: "Ошибка" };
const state = (name) => statusNames[name] || name;
const providers = { yoomoney: "ЮMoney", yookassa: "ЮKassa", stars: "Telegram Stars" };
const providerName = (name) => providers[name] || name;
const eventNames = {
  settings_updated: "Настройки обновлены",
  email_settings_updated: "Настройки почты обновлены",
  marketing_settings_updated: "Настройки SEO и рекламы обновлены",
  sale_terms_saved: "Условия покупки обновлены",
  file_replaced: "PDF заменён",
  telegram_terms_accepted: "Условия покупки приняты в Telegram",
  payment_refunded: "Возврат платежа",
  delivery_requested: "Запрошена доставка",
  order_reviewed: "Сохранена заметка о заказе",
  admin_reply: "Ответ покупателю",
};
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const action = (value) => hidden("action", value);
const empty = "<p>Записей пока нет.</p>";
const channelLabel = (channel) => channel === "email" ? "Email" : "Telegram";
const price = (amount, currency) => currency === "RUB"
  ? `${(amount / 100).toLocaleString("ru-RU")} ₽`
  : `${amount.toLocaleString("ru-RU")} Stars`;
const modeOptions = (active) => ["link", "file"].map((item) =>
  `<option value="${item}"${active === item ? " selected" : ""}>${item === "link" ? "Ссылка" : "PDF-файл"}</option>`).join("");
const table = (key, labels, rows) => rows.length
  ? `<div class="table-wrap" data-table="${key}" role="region" aria-labelledby="${key}-heading" tabindex="0">
    <table><thead><tr>${labels.map((value) => `<th scope="col">${esc(value)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
  : empty;

function login(error = "", status = 200) {
  return html(`<main class="panel"><h1>Панель продавца</h1>
    ${error ? `<p role="alert">${esc(error)}</p>` : ""}
    <form method="post">${action("login")}<label>Пароль<input name="password" type="password" required autocomplete="current-password"></label>
      <button>Войти</button></form></main>`, status);
}

function renderOrder(order, settings) {
  const chips = [order.email, order.telegram_id ? `Telegram ${order.telegram_id}` : ""].filter(Boolean).join(" · ");
  const campaign = order.campaigns && JSON.parse(order.campaigns);
  const source = campaign && [campaign.utm_source, campaign.utm_medium, campaign.utm_campaign].filter(Boolean).join(" / ");
  const send = (channel) => `<form method="post" class="inline">${action("send")}${hidden("id", order.id)}${hidden("channel", channel)}
    <label>${channelLabel(channel)}<select name="mode">${modeOptions(settings[channel === "email" ? "emailMode" : "telegramMode"])}</select></label>
    <button class="secondary">Отправить</button></form>`;
  return `<details class="record"><summary><strong>${esc(price(order.amount, order.currency))}</strong> · ${esc(state(order.status))}
    ${order.test ? " · Тест" : ""} · ${esc(providerName(order.provider))}<small>${esc(date(order.created_at))} · ${esc(chips || "Без контакта")}</small></summary>
    <div class="record-body"><p>Заказ <span class="mono">${esc(order.id)}</span></p><p>Версия PDF <span class="mono">${esc(order.file_id)}</span></p>
    ${source ? `<p>Источник рекламы · ${esc(source)}</p>` : ""}
    ${order.status === "paid" && order.email ? send("email") : ""}
    ${order.status === "paid" && order.telegram_id ? send("telegram") : ""}
    <form method="post">${action("note")}${hidden("id", order.id)}<label>Заметка о проверке
      <textarea name="note" rows="2" maxlength="2000">${esc(order.note)}</textarea></label><button class="secondary">Сохранить заметку</button>
    </form></div></details>`;
}

function dashboard(store, config, page, feedback) {
  const data = store.snapshot((page - 1) * 50);
  const settings = store.settings();
  const stars = starsFor(settings);
  const active = settings.fileId ? store.file(settings.fileId) : undefined;
  const next = Object.values(data).some((items) => items.length === 50);
  const proxyRows = (settings.proxyHealth || []).map((proxy) => [proxy.label, proxy.latencyMs ?? "—", proxy.failures]);
  const mail = mailFormValues(config, settings);
  const marketing = settings.marketing || {};
  const saleTerms = settings.saleTerms || {};
  const exportDays = exportDates();
  return html(`<main class="dashboard">
    <header class="bar"><div><p class="caption">Большая закупка</p><h1>Панель продавца</h1></div>
    <form method="post">${action("logout")}<button class="secondary">Выйти</button></form></header>
    <nav><a href="#orders">Заказы</a><a href="#payments">Платежи</a><a href="#messages">Чаты</a>
      <a href="#delivery">Доставка</a><a href="#config">Настройки</a><a href="#terms">Условия покупки</a><a href="#marketing">SEO и реклама</a></nav>
    ${feedback ? `<p class="feedback" role="status">${esc(feedback)}</p>` : ""}
    <section id="orders"><h2>Заказы</h2>${data.orders.length ? data.orders.map((order) => renderOrder(order, settings)).join("") : empty}</section>
    <section id="payments"><h2 id="payments-heading">История платежей</h2>${table("payments", ["Дата", "Провайдер", "Сумма", "Статус", "Операция", "Заказ"],
      data.payments.map((item) => [date(item.recorded_at), providerName(item.provider), price(item.amount, item.currency), state(item.status), item.external_id, item.order_id]))}</section>
    <section id="messages"><h2 id="messages-heading">История чатов</h2>${table("messages", ["Дата", "Telegram ID", "От кого", "Сообщение"],
      data.chats.map((item) => [date(item.created_at), item.telegram_id, item.direction === "in" ? "Покупатель" : "Магазин", item.body]))}
      ${data.chats.length ? `<form method="post">${action("reply")}<label>Telegram ID из истории<input name="chat" inputmode="numeric" required></label>
        <label>Ответ<textarea name="text" rows="2" maxlength="2000" required></textarea></label><button>Отправить ответ</button></form>` : ""}
    </section>
    <section id="delivery"><h2 id="delivery-heading">История доставки</h2>${table("delivery", ["Дата", "Куда", "Получатель", "Статус", "Попытки", "Ошибка"],
      data.deliveries.map((item) => [date(item.created_at), channelLabel(item.channel), item.destination, state(item.state), item.attempts, item.error]))}</section>
    <div class="bar">${page > 1 ? `<a href="?page=${page - 1}">Новее</a>` : "<span></span>"}
      <span>Страница ${page}</span>${next ? `<a href="?page=${page + 1}">Старее</a>` : "<span></span>"}</div>
    <section id="config"><h2>Настройки продажи и доставки</h2>
      <form method="post">${action("settings")}<div class="fields">
      <label>Цена на сайте в рублях<input name="rubles" type="number" min="1" max="100000" required value="${settings.rubles}"></label>
      <label>Цена одной Star в копейках<input name="starKopeks" type="number" min="0" max="100000" required value="${settings.starKopeks}"></label>
      <label>Email по умолчанию<select name="emailMode">${modeOptions(settings.emailMode)}</select></label>
      <label>Telegram по умолчанию<select name="telegramMode">${modeOptions(settings.telegramMode)}</select></label>
      <label>Контакт поддержки<input name="support" maxlength="200" value="${esc(settings.support)}"></label>
      <label>Внешняя ссылка на условия (если есть)<input type="url" name="termsUrl" maxlength="400" value="${esc(settings.termsUrl)}"></label>
      </div><p>${stars ? `Цена книги в Telegram — ${price(stars, "XTR")}.` : "Цена книги в Telegram ещё не задана."}</p><button>Сохранить настройки</button></form>
      <h3 id="email">Почта для отправки книги</h3>
      <p>${mailOptions(config, settings) ? `Адрес отправителя: ${esc(mail.from)}` : "Доставка по email выключена."}</p>
      <form method="post">${action("mail")}
        <label class="inline"><input name="smtpEnabled" type="checkbox" value="1"${mail.enabled ? " checked" : ""}> Включить отправку по email</label>
        <div class="fields">
          <label>SMTP-сервер<input name="smtpHost" value="${esc(mail.host)}" placeholder="smtp.example.ru" maxlength="253"></label>
          <label>Порт<input name="smtpPort" type="number" min="1" max="65535" value="${esc(mail.port)}"></label>
          <label>Шифрование<select name="smtpTls"><option value="tls"${mail.tls === "tls" ? " selected" : ""}>TLS</option><option value="starttls"${mail.tls === "starttls" ? " selected" : ""}>STARTTLS</option></select></label>
          <label>Логин<input name="smtpUser" value="${esc(mail.user)}" autocomplete="off" maxlength="254"></label>
          <label>Пароль приложения<input name="smtpPassword" type="password" autocomplete="new-password" maxlength="512">
            ${mail.hasPassword ? '<span class="field-hint">Оставьте пустым, чтобы сохранить пароль.</span>' : ""}</label>
          <label>Адрес отправителя<input name="smtpFrom" type="email" value="${esc(mail.from)}" maxlength="254"></label>
        </div>
        <label>Тема письма покупателю<input name="emailSubject" value="${esc(mail.subject)}" maxlength="150"></label>
        <label>Текст письма после оплаты<textarea name="emailBody" rows="5" maxlength="4000">${esc(mail.body)}</textarea></label>
        <p class="field-hint">На месте {link} появится защищённая ссылка на заказ.</p>
        <button>Сохранить настройки почты</button>
      </form>
      <h3>Файл для новых заказов</h3><p>${active ? esc(active.name) + " · " + esc(date(active.created_at)) : "Файл ещё не загружен."}</p>
      <form method="post" enctype="multipart/form-data">${action("upload")}
        <label>Загрузить PDF до 20 МБ<input name="pdf" type="file" accept=".pdf,application/pdf" required></label>
        <button>Заменить файл</button></form>
      <h3 id="proxy-heading">Прокси Telegram</h3>${table("proxy", ["Маршрут", "Задержка, мс", "Ошибок подряд"], proxyRows)}
      <h3 id="audit-heading">Журнал событий</h3>${table("audit", ["Дата", "Действие", "Объект"],
        data.audit.map((item) => [date(item.created_at), eventNames[item.event] || item.event, item.subject]))}
    </section>
    <section id="terms"><h2>Условия покупки книги</h2>
      <p>${termsPublished(config, settings) ? '<a href="/terms">Открыть опубликованные условия</a>' : '<a href="/admin/terms">Открыть черновик условий</a>'}</p>
      <form method="post">${action("sale-terms")}<div class="fields">
        <label>ФИО продавца для публикации<input name="sellerName" maxlength="120" value="${esc(saleTerms.name)}"></label>
        <label>ИНН для публикации<input name="sellerInn" inputmode="numeric" pattern="[0-9]{12}" maxlength="12" value="${esc(saleTerms.inn)}"></label>
        <label>Контакт продавца<input name="sellerContact" maxlength="200" value="${esc(saleTerms.contact)}" placeholder="@пользователь или email"></label>
      </div>
        <p class="field-hint">Если оставить контакт пустым, используем контакт поддержки из настроек или Telegram-бота магазина.</p>
        <label class="inline"><input name="publishTerms" type="checkbox" value="1"${saleTerms.enabled ? " checked" : ""}> Опубликовать условия на сайте и подключить ссылку в Telegram</label>
        <button>Сохранить условия</button>
      </form>
    </section>
    <section id="marketing"><h2>SEO и реклама</h2>
      <form method="post">${action("marketing")}<div class="fields">
        <label>Номер счётчика Яндекс Метрики<input name="counter" inputmode="numeric" pattern="[1-9][0-9]{0,14}" maxlength="15" value="${esc(marketing.counter)}"></label>
        <label>Код подтверждения Яндекс Вебмастера<input name="yandex" maxlength="160" value="${esc(marketing.yandex)}"></label>
        <label>Код подтверждения Google Search Console<input name="google" maxlength="160" value="${esc(marketing.google)}"></label>
        <label>Ссылка на политику конфиденциальности<input name="policyUrl" type="url" maxlength="400" value="${esc(marketing.policyUrl)}"></label>
      </div><button>Сохранить SEO и рекламу</button></form>
      <p>Карта сайта · <a href="/sitemap.xml">sitemap.xml</a>. Цель в Метрике · <code>${purchaseGoal}</code>.</p>
      ${marketing.counter ? `<form method="post" class="inline">${action("conversions")}
        <label>Дата оплаты по Новосибирску<input name="day" type="date" min="${exportDays.first}" max="${exportDays.last}" value="${exportDays.yesterday}" required></label>
        <button class="secondary">Скачать оплаченные конверсии CSV</button></form>` : "<p>Укажите номер счётчика, чтобы включить настройки аналитики на лендинге и выгрузку конверсий.</p>"}
    </section>
  </main>`);
}

const messages = {
  saved: "Сохранено.",
  queued: "Поставлено в очередь.",
  invalid: "Проверьте значения и доступ к заказу.",
  "terms-invalid": "Проверьте ФИО продавца и контакт. Если указываете ИНН, введите 12 цифр.",
  upload: "Выберите PDF-файл размером до 20 МБ.",
};

export function adminGet(request) {
  const { config, store } = runtime();
  if (!adminReady(config)) return new Response(null, { status: 404, headers: privateHeaders });
  if (!authorized(request, config)) return login();
  const params = new URL(request.url).searchParams;
  const page = Math.max(1, Math.min(20_000, Math.floor(Number(params.get("page"))) || 1));
  return dashboard(store, config, page, messages[params.get("result")]);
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
  if (!loggedIn) {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
    if (!store.allow("admin:" + ip, 8, 900_000)) return login("Слишком много попыток. Попробуйте позже.", 429);
    if (verb !== "login" || !equal(form.get("password"), config.adminPassword)) return login("Пароль не подошёл.", 401);
    return redirect("/admin", { "Set-Cookie": sessionCookie(config) });
  }
  const back = (result, section = "") => redirect(`/admin?result=${result}${section}`);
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
      store.updateSettings({ rubles: Number(form.get("rubles")), starKopeks: Number(form.get("starKopeks")),
        support: String(form.get("support") || "").trim(), termsUrl: String(form.get("termsUrl") || "").trim(),
        emailMode: form.get("emailMode"), telegramMode: form.get("telegramMode") });
      return back("saved", "#config");
    }
    if (verb === "upload") {
      const file = form.get("pdf");
      if (!(file instanceof File) || file.size > maxPdfBytes || file.size < 5) return back("upload", "#config");
      await uploadPdf(store, file.name, Buffer.from(await file.arrayBuffer()));
      return back("saved", "#config");
    }
    if (verb === "note" && orderIdValid(id) && store.noteOrder(id, form.get("note"))) return back("saved", "#orders");
    if (verb === "send" && orderIdValid(id) && store.sendManually(id, form.get("channel"), form.get("mode"))) {
      return back("queued", "#delivery");
    }
    if (verb === "reply") {
      const chat = form.get("chat");
      const text = String(form.get("text") || "").trim();
      if (validTelegramId(chat) && text.length > 0 && text.length <= 2000 && store.hasChat(chat)) {
        store.enqueue({ channel: "telegram", destination: chat, kind: "message", body: JSON.stringify({ text }) });
        store.audit("admin_reply", chat);
        return back("queued", "#messages");
      }
    }
  } catch {
    const section = verb === "marketing" || verb === "conversions" ? "#marketing"
      : verb === "upload" ? "#config" : verb === "sale-terms" ? "#terms" : "";
    return back(verb === "upload" ? "upload" : verb === "sale-terms" ? "terms-invalid" : "invalid", section);
  }
  return back("invalid");
}

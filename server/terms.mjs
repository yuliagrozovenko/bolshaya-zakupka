import { esc, html } from "./http.mjs";
import { validEmail } from "./store.mjs";

const telegramName = /^[a-z\d_]{5,32}$/i;
const sellerName = (value) => typeof value === "string" && value.length <= 120
  && /^\p{L}[\p{L}\p{M}'’.-]*(?: \p{L}[\p{L}\p{M}'’.-]*)+$/u.test(value);

function contactHref(value) {
  if (typeof value !== "string" || value.length > 200) return "";
  if (validEmail(value)) return "mailto:" + value;
  if (value.startsWith("@") && telegramName.test(value.slice(1))) return "https://t.me/" + value.slice(1);
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {}
  return "";
}

export function termsContact(config, settings) {
  const bot = config.telegramUsername;
  for (const contact of [settings.saleTerms?.contact, settings.support, bot && "@" + bot]) {
    const href = contactHref(contact);
    if (href) return { text: contact, href: bot && href.toLowerCase() === `https://t.me/${bot}`.toLowerCase()
      ? href + "?start=support" : href };
  }
}

export function termsPublished(config, settings) {
  return Boolean(settings.saleTerms?.enabled && sellerName(settings.saleTerms.name) && termsContact(config, settings));
}

export function termsLink(config, settings) {
  if (config.origin.startsWith("https://") && termsPublished(config, settings)) {
    return config.origin + "/terms";
  }
  return settings.termsUrl || "";
}

export function parseSaleTerms(form, config, settings) {
  const field = (name) => String(form.get(name) || "").trim();
  const name = field("sellerName").replace(/\s+/gu, " ");
  const inn = field("sellerInn");
  const contact = field("sellerContact");
  const enabled = form.get("publishTerms") === "1";
  if ((name && !sellerName(name)) || (inn && !/^\d{12}$/.test(inn)) || (contact && !contactHref(contact))) {
    throw new Error("Проверьте реквизиты продавца");
  }
  const saleTerms = { name, inn, contact, enabled, publishedAt: enabled ? Date.now() : null };
  if (enabled && !termsPublished(config, { ...settings, saleTerms })) {
    throw new Error("Укажите ФИО и контакт для обращений");
  }
  return saleTerms;
}

export function termsPage(config, settings, preview = false) {
  const saleTerms = settings.saleTerms || {};
  const contact = termsContact(config, settings);
  const updated = saleTerms.publishedAt && new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Novosibirsk",
  }).format(saleTerms.publishedAt);
  const contactLink = contact ? `<a href="${esc(contact.href)}">${esc(contact.text)}</a>` : "указывается продавцом";
  return html(`<main class="panel terms">
    <header>
      <a class="caption" href="${preview ? "/admin?tab=terms" : "/"}">Большая закупка</a>
      <h1>Условия покупки книги</h1>
      <p class="terms-subtitle">${preview ? "Предпросмотр для продавца" : "Публичная оферта"}</p>
      ${updated ? `<p class="caption">Редакция от ${esc(updated)}</p>` : ""}
    </header>
    <section>
      <h2>Что вы получите</h2>
      <p>После подтверждения оплаты вы получаете электронную книгу «Большая закупка» в формате PDF.</p>
      <ul>
        <li>Меню домашних заготовок на 2–3 недели</li>
        <li>Список продуктов для закупки ингредиентов</li>
        <li>Рецепты заготовок из творога, курицы, говядины и фарша</li>
        <li>План приготовления и советы по организации работы на кухне</li>
      </ul>
      <p>Для чтения подойдёт телефон, планшет или компьютер с программой для PDF.</p>
    </section>
    <section>
      <h2>Оплата</h2>
      <p>На сайте цена указана в рублях, а способ оплаты выбирается при оформлении. Для покупок в боте и Mini App Telegram используется Telegram Stars. Сумма отображается до подтверждения оплаты.</p>
      <p>Оплачивая заказ, вы принимаете эти условия. Продавец выдаёт чек в порядке, предусмотренном законодательством. Контакт для получения чека можно сообщить продавцу через поддержку.</p>
    </section>
    <section>
      <h2>Где скачать книгу</h2>
      <p>Для покупки на сайте кнопка скачивания появится на странице заказа после подтверждения оплаты. Если закрыли её, воспользуйтесь сохранённой ссылкой или откройте <a href="/order">последний заказ</a> в том же браузере.</p>
      <p>Покупка в Telegram появится в разделе «Мои покупки» Mini App и по команде <code>/orders</code> в боте. Если при покупке доступна доставка на email и вы указали адрес, продавец также отправит письмо со ссылкой или файлом.</p>
      <p>Сохраните PDF на устройстве. Если ссылка перестала открываться, обратитесь в поддержку.</p>
    </section>
    <section>
      <h2>Вопросы по покупке и возврату</h2>
      <p>Если платёж прошёл, а книга недоступна, файл повреждён или сумма списалась повторно, напишите в поддержку. Укажите номер заказа, если он сохранился. Для поиска платежа также подойдут дата, сумма и подтверждение операции.</p>
      <p>Продавец проверит оплату и поможет восстановить доступ или предоставит исправный файл. Если предоставить оплаченную книгу невозможно, продавец возвращает полную стоимость заказа. При подтверждённом повторном списании за один заказ продавец возвращает лишний платёж.</p>
      <p>Заявления об отказе от покупки и возврате рассматриваются в порядке и сроки, предусмотренные законодательством Российской Федерации. Одобренный возврат покупки в Telegram производится в Stars.</p>
    </section>
    <section>
      <h2>Использование книги</h2>
      <p>Вы можете читать, сохранять и распечатывать книгу для личного использования. Публикация, перепродажа и рассылка PDF допускаются с согласия правообладателя или в случаях, предусмотренных законом.</p>
    </section>
    <section>
      <h2>Продавец и поддержка</h2>
      <p>${saleTerms.name ? esc(saleTerms.name) : "ФИО продавца указывается в админке"}</p>
      ${saleTerms.inn ? `<p>ИНН ${esc(saleTerms.inn)}</p>` : ""}
      <p>Контакт по вопросам оплаты, чека, скачивания и возврата · ${contactLink}</p>
      ${config.telegramUsername ? "<p>Для обращения в боте магазина используйте команду <code>/support</code>.</p>" : ""}
      ${settings.marketing?.policyUrl ? `<p><a href="${esc(settings.marketing.policyUrl)}">Политика конфиденциальности</a></p>` : ""}
    </section>
    <a class="button secondary" href="${preview ? "/admin?tab=terms" : "/#buy"}">${preview ? "Вернуться к настройкам" : "Вернуться к книге"}</a>
  </main>`);
}

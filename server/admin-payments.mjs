import { esc } from "./http.mjs";
import { paymentConfig, receiptSubjects } from "./payment-settings.mjs";
import { webMethods } from "./payments.mjs";
import { starsReady } from "./stars.mjs";
import { starsFor } from "./store.mjs";
import { paymentAddress, paymentSetup } from "./admin-payment-guide.mjs";
import { adminUrl } from "../public/admin-routes.js";

const option = (value, label, active) =>
  `<option value="${esc(value)}"${active === value ? " selected" : ""}>${esc(label)}</option>`;
const checkbox = (name, checked, text) =>
  `<label class="inline"><input name="${name}" type="checkbox" value="1"${checked ? " checked" : ""}> ${text}</label>`;

function starsForm(config, settings) {
  const quote = starsFor(settings);
  const available = starsReady(config, settings);
  const status = available ? "Оплата доступна в боте и Mini App" : settings.telegramPayments
    ? "Для запуска нужны цена, PDF, подключённый бот и опубликованные условия"
    : "Оплата Stars выключена";
  return `<div class="admin-price-strip">
    <p>Текущая цена <strong>${quote ? `${quote.toLocaleString("ru-RU")} Stars` : "Не задана"}</strong></p>
    <small data-state="${available ? "paid" : "pending"}">${status}</small>
  </div>
  ${paymentSetup("stars")}
  <form method="post">
    <input type="hidden" name="action" value="payment-stars">
    ${checkbox("starsEnabled", settings.telegramPayments, "Принимать Stars")}
    <label>Цена книги, Stars<input name="starsAmount" type="number" min="1" max="10000" inputmode="numeric"
      value="${settings.starsAmount || ""}" aria-describedby="stars-hint"></label>
    <p class="field-hint" id="stars-hint">Введите сумму счёта для бота и Mini App. Пустое поле включает расчёт по цене сайта.</p>
    <details class="admin-disclosure">
      <summary>Расчёт из рублей<span class="admin-chevron" aria-hidden="true"></span></summary>
      <label>Коэффициент, коп. за Star<input name="starKopeks" type="number" min="0" max="100000" value="${settings.starKopeks}" required aria-describedby="stars-rate-hint"></label>
      <p class="field-hint" id="stars-rate-hint">Цена книги в копейках делится на коэффициент. Результат округляется вверх</p>
    </details>
    <button>Сохранить цену в Stars</button>
  </form>`;
}

export function paymentForms(tab, config, store, settings) {
  if (tab === "stars") return starsForm(config, settings);
  if (tab === "billing") return `<form method="post">
    <input type="hidden" name="action" value="payment-price">
    <label>Цена книги на сайте, ₽<input name="rubles" type="number" min="1" max="100000" required value="${settings.rubles}" aria-describedby="rubles-hint"></label>
    <p class="field-hint" id="rubles-hint">Укажите цену в целых рублях. Она появится на витрине и будет применяться к новым заказам.</p>
    <button>Сохранить цену</button>
  </form>
  <p class="admin-setting-hint">Инструкции по подключению есть на вкладках
    <a href="${adminUrl("yoomoney")}">ЮMoney</a>, <a href="${adminUrl("yookassa")}">ЮKassa</a> и <a href="${adminUrl("stars")}">Telegram Stars</a>.</p>`;
  const profile = paymentConfig(config, store);
  const methods = webMethods(profile, settings);
  const revision = esc(profile.paymentProfileId ?? "");
  const formFields = (action) =>
    `<input type="hidden" name="action" value="${action}"><input type="hidden" name="revision" value="${revision}">`;
  if (tab === "yoomoney") return `
      <p class="field-hint">${methods.some((method) => method.name === "wallet") ? "Карта и кошелёк доступны на сайте" : "ЮMoney недоступен покупателям"}</p>
      ${paymentSetup("yoomoney")}
      ${paymentAddress(config.origin, "yoomoney")}
      <form method="post">${formFields("payment-yoomoney")}
        ${checkbox("moneyEnabled", profile.yooMoneyEnabled, "Принимать оплату через ЮMoney")}
        <div class="fields">
          <label>Номер кошелька<input name="wallet" inputmode="numeric" pattern="[0-9]{10,20}" maxlength="20" value="${esc(profile.yooMoneyWallet)}" aria-describedby="wallet-hint">
            <span class="field-hint" id="wallet-hint">Номер кошелька получателя указан в личном кабинете ЮMoney</span></label>
          <label>Секрет HTTP-уведомлений<input name="moneySecret" type="password" maxlength="512" autocomplete="new-password" aria-describedby="money-secret-hint">
            <span class="field-hint" id="money-secret-hint">${profile.yooMoneySecret ? "Секрет сохранён. Для того же кошелька поле можно оставить пустым" : "Возьмите в настройках HTTP-уведомлений ЮMoney"}</span>
          </label>
        </div><button>Сохранить ЮMoney</button>
      </form>`;
  const subject = profile.receiptSubject || "intellectual_activity";
  const subjectOptions = { ...receiptSubjects };
  if (!Object.hasOwn(subjectOptions, subject)) subjectOptions[subject] = subject;
  return `
      <p class="field-hint">${methods.some((method) => method.name === "card") ? (profile.yooKassaMode === "test" ? "На сайте доступна тестовая оплата" : "Оплата картой через ЮKassa доступна на сайте") : "ЮKassa недоступна покупателям"}</p>
      ${paymentSetup("yookassa")}
      ${paymentAddress(config.origin, "yookassa")}
      <form method="post">${formFields("payment-yookassa")}
        ${checkbox("kassaEnabled", profile.yooKassaEnabled, "Принимать оплату через ЮKassa")}
        <div class="fields">
          <label>Идентификатор магазина<input name="shopId" inputmode="numeric" pattern="[0-9]{1,20}" maxlength="20" value="${esc(profile.yooKassaShopId)}" aria-describedby="shop-hint">
            <span class="field-hint" id="shop-hint">Скопируйте Shop ID выбранного магазина из кабинета ЮKassa</span></label>
          <label>Секретный ключ<input name="kassaKey" type="password" maxlength="512" autocomplete="new-password" aria-describedby="kassa-key-hint">
            <span class="field-hint" id="kassa-key-hint">${profile.yooKassaKey ? "Ключ сохранён. Для того же магазина и режима поле можно оставить пустым" : "Возьмите в разделе ключей API магазина ЮKassa"}</span>
          </label>
          <label>Режим<select name="kassaMode" aria-describedby="kassa-mode-hint">${option("test", "Тестовый", profile.yooKassaMode || "test")}${option("live", "Боевой", profile.yooKassaMode)}</select>
            <span class="field-hint" id="kassa-mode-hint">Выберите режим, соответствующий магазину и его ключу API</span></label>
          <label>Как выдаётся чек<select name="receiptMode" aria-describedby="receipt-hint">
            ${option("", "Тест без чека", profile.receiptMode)}
            ${option("seller", "Чек выдаёт продавец", profile.receiptMode)}
            ${option("yookassa", "Чек передаёт ЮKassa", profile.receiptMode)}
          </select><span class="field-hint" id="receipt-hint">Согласуйте способ выдачи чека с настройками магазина в ЮKassa</span></label>
        </div>
        <details class="admin-disclosure" id="kassa-receipt"${profile.receiptMode === "yookassa" ? " open" : ""}>
          <summary>Параметры чека через ЮKassa<span class="admin-chevron" aria-hidden="true"></span></summary>
          <div class="fields">
          <label>Код ставки НДС<input name="receiptVat" type="number" min="1" max="12" value="${esc(profile.receiptVat || 1)}" required aria-describedby="vat-hint">
            <span class="field-hint" id="vat-hint">Возьмите код ставки из настроек чека вашего магазина</span></label>
          <label>Предмет расчёта<select name="receiptSubject" aria-describedby="subject-hint">${Object.entries(subjectOptions).map(([value, name]) =>
            option(value, name, subject)).join("")}</select><span class="field-hint" id="subject-hint">Категория позиции для чека по настройкам вашей кассы</span></label>
        </div></details><button>Сохранить ЮKassa</button>
      </form>`;
}

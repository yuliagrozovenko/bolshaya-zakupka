import { esc } from "./http.mjs";
import { paymentConfig, receiptSubjects } from "./payment-settings.mjs";
import { webMethods } from "./payments.mjs";
import { starsReady } from "./stars.mjs";
import { starsFor } from "./store.mjs";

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
  <form method="post">
    <input type="hidden" name="action" value="payment-stars">
    ${checkbox("starsEnabled", settings.telegramPayments, "Принимать Stars")}
    <label>Цена книги, Stars<input name="starsAmount" type="number" min="1" max="10000" inputmode="numeric"
      value="${settings.starsAmount || ""}" aria-describedby="stars-hint"></label>
    <p class="field-hint" id="stars-hint">Пустое поле включает расчёт по цене книги на сайте</p>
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
    <label>Цена книги на сайте, ₽<input name="rubles" type="number" min="1" max="100000" required value="${settings.rubles}"></label>
    <button>Сохранить цену</button>
  </form>`;
  const profile = paymentConfig(config, store);
  const methods = webMethods(profile, settings);
  const revision = esc(profile.paymentProfileId ?? "");
  const formFields = (action) =>
    `<input type="hidden" name="action" value="${action}"><input type="hidden" name="revision" value="${revision}">`;
  const notice = (name, path) => `<div class="admin-endpoint">
    <span>${name}</span><code>${esc(config.origin + path)}</code></div>`;
  if (tab === "yoomoney") return `
      <p class="field-hint">${methods.some((method) => method.name === "wallet") ? "Карта и кошелёк доступны на сайте" : "ЮMoney недоступен покупателям"}</p>
      ${notice("Адрес для HTTP-уведомлений", "/api/payments/yoomoney")}
      <form method="post">${formFields("payment-yoomoney")}
        ${checkbox("moneyEnabled", profile.yooMoneyEnabled, "Принимать оплату через ЮMoney")}
        <div class="fields">
          <label>Номер кошелька<input name="wallet" inputmode="numeric" pattern="[0-9]{10,20}" maxlength="20" value="${esc(profile.yooMoneyWallet)}"></label>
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
      ${notice("Адрес для уведомлений API", "/api/payments/yookassa")}
      <form method="post">${formFields("payment-yookassa")}
        ${checkbox("kassaEnabled", profile.yooKassaEnabled, "Принимать оплату через ЮKassa")}
        <div class="fields">
          <label>Идентификатор магазина<input name="shopId" inputmode="numeric" pattern="[0-9]{1,20}" maxlength="20" value="${esc(profile.yooKassaShopId)}"></label>
          <label>Секретный ключ<input name="kassaKey" type="password" maxlength="512" autocomplete="new-password" aria-describedby="kassa-key-hint">
            <span class="field-hint" id="kassa-key-hint">${profile.yooKassaKey ? "Ключ сохранён. Для того же магазина и режима поле можно оставить пустым" : "Возьмите в разделе ключей API магазина ЮKassa"}</span>
          </label>
          <label>Режим<select name="kassaMode">${option("test", "Тестовый", profile.yooKassaMode || "test")}${option("live", "Боевой", profile.yooKassaMode)}</select></label>
          <label>Как выдаётся чек<select name="receiptMode" aria-describedby="receipt-hint">
            ${option("", "Тест без чека", profile.receiptMode)}
            ${option("seller", "Чек выдаёт продавец", profile.receiptMode)}
            ${option("yookassa", "Чек передаёт ЮKassa", profile.receiptMode)}
          </select><span class="field-hint" id="receipt-hint">Согласуйте способ выдачи чека с настройками магазина в ЮKassa</span></label>
        </div>
        <details class="admin-disclosure" id="kassa-receipt"${profile.receiptMode === "yookassa" ? " open" : ""}>
          <summary>Параметры чека через ЮKassa<span class="admin-chevron" aria-hidden="true"></span></summary>
          <div class="fields">
          <label>Код ставки НДС<input name="receiptVat" type="number" min="1" max="12" value="${esc(profile.receiptVat || 1)}" required></label>
          <label>Предмет расчёта<select name="receiptSubject">${Object.entries(subjectOptions).map(([value, name]) =>
            option(value, name, subject)).join("")}</select></label>
        </div></details><button>Сохранить ЮKassa</button>
      </form>`;
}

import { esc } from "./http.mjs";
import { paymentConfig, receiptSubjects } from "./payment-settings.mjs";
import { webMethods } from "./payments.mjs";
import { starsReady } from "./stars.mjs";
import { starsFor } from "./store.mjs";

const option = (value, label, active) =>
  `<option value="${esc(value)}"${active === value ? " selected" : ""}>${esc(label)}</option>`;
const checkbox = (name, checked, text) =>
  `<label class="inline"><input name="${name}" type="checkbox" value="1"${checked ? " checked" : ""}> ${text}</label>`;

export function paymentForms(config, store, settings, feedback) {
  const profile = paymentConfig(config, store);
  const methods = webMethods(profile, settings);
  const revision = esc(profile.paymentProfileId ?? "");
  const formFields = (action) =>
    `<input type="hidden" name="action" value="${action}"><input type="hidden" name="revision" value="${revision}">`;
  const notice = (name, path) => `<div class="admin-endpoint">
    <span>${name}</span><code>${esc(config.origin + path)}</code></div>`;
  const quote = starsFor(settings);
  const available = starsReady(config, settings);
  const starsStatus = available ? "Оплата доступна." : settings.telegramPayments
    ? "Для запуска нужны цена, PDF, подключённый бот и опубликованные условия."
    : "Оплата Stars выключена.";
  const subject = profile.receiptSubject || "intellectual_activity";
  const subjectOptions = { ...receiptSubjects };
  if (!Object.hasOwn(subjectOptions, subject)) subjectOptions[subject] = subject;
  return `<section id="billing" aria-labelledby="billing-title"><h2 id="billing-title">Настройки оплаты</h2>
    ${feedback("billing")}
    <form method="post">
      <input type="hidden" name="action" value="payment-price">
      <label>Цена книги на сайте, ₽<input name="rubles" type="number" min="1" max="100000" required value="${settings.rubles}"></label>
      <button>Сохранить цену</button>
    </form>
    <div class="admin-subsection" id="yoomoney"><h3>ЮMoney</h3>${feedback("yoomoney")}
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
      </form>
    </div>
    <div class="admin-subsection" id="yookassa"><h3>ЮKassa</h3>${feedback("yookassa")}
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
        <fieldset class="admin-fieldset"><legend>Для чека через ЮKassa</legend><div class="fields">
          <label>Код ставки НДС<input name="receiptVat" type="number" min="1" max="12" value="${esc(profile.receiptVat || 1)}" required></label>
          <label>Предмет расчёта<select name="receiptSubject">${Object.entries(subjectOptions).map(([value, name]) =>
            option(value, name, subject)).join("")}</select></label>
        </div></fieldset><button>Сохранить ЮKassa</button>
      </form>
    </div>
    <div class="admin-subsection" id="stars"><h3>Telegram Stars</h3>${feedback("stars")}
      <form method="post">
        <input type="hidden" name="action" value="payment-stars">
        ${checkbox("starsEnabled", settings.telegramPayments, "Принимать Stars в боте и Mini App")}
        <label>Коэффициент для расчёта цены Stars, коп.<input name="starKopeks" type="number" min="0" max="100000" value="${settings.starKopeks}" required aria-describedby="stars-hint"></label>
        <p class="field-hint" id="stars-hint">Цена книги в копейках делится на этот коэффициент и округляется вверх. Фактическое вознаграждение за Star определяет Telegram.
          ${quote ? `При сохранённых настройках книга стоит ${quote.toLocaleString("ru-RU")} Stars.` : ""}
          ${starsStatus}</p>
        <button>Сохранить Telegram Stars</button>
      </form>
    </div>
  </section>`;
}

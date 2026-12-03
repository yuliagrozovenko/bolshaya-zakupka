import { adminUrl } from "../public/admin-routes.js";
import { esc } from "./http.mjs";

export function paymentAddress(origin, provider) {
  const url = esc(origin + "/api/payments/" + provider);
  return `<div class="admin-endpoint" data-copy-address>
    <label>Адрес для HTTP-уведомлений<input type="url" readonly value="${url}"></label>
    <button class="secondary" type="button" hidden>Скопировать адрес</button>
    <small class="field-hint" role="status"></small>
  </div>`;
}

const link = (tab, text) => `<a href="${adminUrl(tab)}">${text}</a>`;

export function paymentSetup(provider) {
  const steps = {
    yoomoney: `
      <ol>
        <li>Войдите в кошелёк получателя и откройте
          <a href="https://yoomoney.ru/transfer/myservices/http-notification" target="_blank" rel="noopener noreferrer">HTTP-уведомления ЮMoney</a>.</li>
        <li>Вставьте адрес из поля на этой странице, включите отправку уведомлений и сохраните настройки кошелька. Для приёма платежей магазин должен быть доступен по HTTPS.</li>
        <li>Введите здесь номер кошелька и секрет HTTP-уведомлений. Включите приём оплаты и нажмите «Сохранить ЮMoney».</li>
        <li>Вернитесь в настройки кошелька и нажмите «Протестировать». Затем проверьте, что на витрине появились способы оплаты картой и кошельком.</li>
      </ol>
      <p class="field-hint">У кошелька один адрес HTTP-уведомлений. Тест проверяет адрес и подпись. Для проверки выдачи книги нужен платёж, связанный с заказом.</p>
      <p><a href="https://yoomoney.ru/docs/payment-buttons/using-api/notifications" target="_blank" rel="noopener noreferrer">Документация ЮMoney по уведомлениям</a></p>`,
    yookassa: `
      <ol>
        <li>Войдите в <a href="https://yookassa.ru/my" target="_blank" rel="noopener noreferrer">личный кабинет ЮKassa</a> и выберите нужный магазин. Для первой проверки используйте тестовый.</li>
        <li>Откройте «Интеграция → Ключи API». Скопируйте идентификатор магазина и выпустите секретный ключ для этого магазина.</li>
        <li>В «Интеграция → HTTP-уведомления» укажите адрес из поля на этой странице. Включите события <code>payment.succeeded</code> и <code>refund.succeeded</code>.</li>
        <li>Введите здесь идентификатор и ключ, выберите режим и сохраните. Перед боевым запуском укажите, кто выдаёт чек. Если чек передаёт ЮKassa, укажите ставку НДС и предмет расчёта по настройкам магазина.</li>
        <li>Проведите тестовый платёж и проверьте его в ${link("payments", "истории платежей")}. Тестовый заказ выдаёт подтверждение вместо платного PDF.</li>
      </ol>
      <p><a href="https://yookassa.ru/docs/support/merchant/payments/implement/test-store" target="_blank" rel="noopener noreferrer">Тестовый магазин</a> ·
        <a href="https://yookassa.ru/docs/support/merchant/payments/http-notifications" target="_blank" rel="noopener noreferrer">HTTP-уведомления ЮKassa</a></p>`,
    stars: `
      <ol>
        <li>Если бота ещё нет, откройте <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> и отправьте <code>/newbot</code>. В окружении сервера задайте токен, имя бота и HTTPS-адрес витрины. После запуска обработчик настроит кнопку Mini App.</li>
        <li>Загрузите ${link("book-file", "PDF книги")} и опубликуйте ${link("terms", "условия покупки")}. Включите здесь приём Stars и укажите цену.</li>
        <li>В личном чате с ботом отправьте <code>/buy</code> и проверьте сумму. Затем откройте Mini App кнопкой «Открыть книгу» и проверьте ту же цену. Готовые покупки доступны по <code>/orders</code>.</li>
        <li>Чтобы получать сообщения об оплатах и обращениях, добавьте свой Telegram ID в ${link("telegram-admins", "настройках Telegram")}. Проверить доставку можно там же.</li>
      </ol>
      <p><a href="https://core.telegram.org/bots/payments-stars" target="_blank" rel="noopener noreferrer">Правила и тестирование Stars</a> ·
        <a href="https://core.telegram.org/bots/webapps#launching-mini-apps-from-the-menu-button" target="_blank" rel="noopener noreferrer">Кнопка Mini App</a></p>`,
  };
  return `<details class="admin-disclosure admin-setup">
    <summary>Как подключить<span class="admin-chevron" aria-hidden="true"></span></summary>
    ${steps[provider]}
  </details>`;
}

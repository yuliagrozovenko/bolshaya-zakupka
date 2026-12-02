import { runtime } from "../../server/config.mjs";
import { esc, html } from "../../server/http.mjs";

export function GET() {
  const { config } = runtime();
  const bot = config.telegramUsername;
  const openBot = bot && /^[a-z\d_]{5,32}$/i.test(bot)
    ? `<a id="open-bot" class="button" href="https://t.me/${esc(bot)}" hidden>Открыть бота в Telegram</a>` : "";
  const supportLink = openBot
    ? `<a id="support-link" href="https://t.me/${esc(bot)}?start=support">Написать продавцу в Telegram</a>` : "";
  return html(`<main class="panel mini">
    <header class="mini-intro">
      <img class="mini-cover" src="/media/telegram-avatar.jpg" alt="" width="480" height="480">
      <div><p class="caption">Кулинарная книга в PDF</p><h1>Большая закупка</h1><p>Рецепты домашних заготовок</p></div>
    </header>
    <p id="status" role="status">Загружаем приложение…</p>
    ${openBot}
    <div id="shop" hidden>
      <form id="buy">
        <label hidden>Email для доставки <span class="field-hint">По желанию</span><input name="email" type="email" autocomplete="email" maxlength="254" disabled></label>
        <a id="terms" hidden target="_blank" rel="noopener noreferrer">Условия покупки</a>
        <label class="inline" hidden><input name="accepted" type="checkbox" required disabled> Принимаю условия покупки</label>
        <button id="pay" disabled>Загружаем цену</button>
        <p id="site-price" class="field-hint" hidden></p>
      </form>
      <div class="history-heading"><h2>Мои покупки</h2><button id="refresh" type="button" class="secondary">Обновить</button></div>
      <div id="orders"></div>
      <div id="order-pages" class="inline"></div>
      <p id="support"></p>
      ${supportLink}
    </div>
  </main><script src="https://telegram.org/js/telegram-web-app.js"></script><script src="/mini-commerce.js" defer></script>`);
}

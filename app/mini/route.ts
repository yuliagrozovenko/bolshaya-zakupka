import { html } from "../../server/http.mjs";

export function GET() {
  return html(`<main class="panel mini">
    <img class="mini-cover" src="/media/cover.webp" alt="Обложка кулинарной книги" width="125" height="177">
    <h1>Большая закупка</h1>
    <p>Электронная книга домашних заготовок в PDF.</p>
    <form id="buy">
      <label>Email для доставки, по желанию<input name="email" type="email" maxlength="254"></label>
      <a id="terms" hidden target="_blank" rel="noopener noreferrer">Условия покупки</a>
      <label class="inline"><input name="accepted" type="checkbox" required> Принимаю условия покупки</label>
      <button id="pay" disabled>Открытие Telegram…</button>
    </form>
    <p id="status" role="status"></p>
    <h2>Мои покупки</h2>
    <div id="orders"></div>
    <div id="order-pages" class="inline"></div>
    <button id="refresh" type="button" class="secondary">Обновить список</button>
    <p id="support"></p>
  </main><script src="https://telegram.org/js/telegram-web-app.js"></script><script src="/mini-commerce.js" defer></script>`);
}

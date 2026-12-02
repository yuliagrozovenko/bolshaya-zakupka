import { html } from "../../server/http.mjs";

export function GET() {
  return html(`<main class="panel mini">
    <header class="mini-intro">
      <img class="mini-cover" src="/media/cover.webp" alt="Обложка книги «Большая закупка»" width="125" height="177">
      <div><p class="caption">Кулинарная книга в PDF</p><h1>Большая закупка</h1><p>Рецепты домашних заготовок</p></div>
    </header>
    <form id="buy">
      <label>Email для доставки <span class="field-hint">По желанию</span><input name="email" type="email" autocomplete="email" maxlength="254"></label>
      <a id="terms" hidden target="_blank" rel="noopener noreferrer">Условия покупки</a>
      <label class="inline"><input name="accepted" type="checkbox" required> Принимаю условия покупки</label>
      <button id="pay" disabled>Загружаем цену</button>
      <p id="site-price" class="field-hint" hidden></p>
    </form>
    <p id="status" role="status"></p>
    <div class="history-heading"><h2>Мои покупки</h2><button id="refresh" type="button" class="secondary">Обновить</button></div>
    <div id="orders"></div>
    <div id="order-pages" class="inline"></div>
    <p id="support"></p>
  </main><script src="https://telegram.org/js/telegram-web-app.js"></script><script src="/mini-commerce.js" defer></script>`);
}

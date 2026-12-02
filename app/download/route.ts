import { runtime } from "../../server/config.mjs";
import { esc, html } from "../../server/http.mjs";
import { privateHeaders } from "../../server/security.mjs";

export function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("order");
  const { store } = runtime();
  const order = store.byToken(token, "buyer") ?? store.byToken(token, "download");
  if (order?.status !== "paid") {
    return new Response("Доступ к скачиванию закрыт", { status: 403, headers: privateHeaders });
  }
  return html(`<main class="panel">
    <p class="caption">Большая закупка</p>
    <h1>${order.test ? "Скачать тестовый файл" : "Скачать книгу"}</h1>
    <p id="download-status" role="status">Готовим файл к скачиванию.</p>
    <progress id="download-progress" max="100" value="0" aria-label="Скачивание файла" hidden></progress>
    <div class="inline">
      <a class="button" id="download-save" download hidden>Сохранить файл</a>
      <button class="secondary" id="download-retry" type="button" hidden>Повторить загрузку</button>
      <a id="download-direct" href="api/download?order=${esc(token)}" download>Скачать напрямую</a>
    </div>
  </main><script src="download-pdf.js" defer></script>`);
}

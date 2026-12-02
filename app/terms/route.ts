import { runtime } from "../../server/config.mjs";
import { html } from "../../server/http.mjs";
import { termsPage, termsPublished } from "../../server/terms.mjs";

export function GET() {
  const { config, store } = runtime();
  const settings = store.settings();
  if (termsPublished(config, settings)) return termsPage(config, settings);
  return html('<main class="panel"><h1>Условия ещё не опубликованы</h1><a class="button" href="/">Вернуться к книге</a></main>', 404);
}

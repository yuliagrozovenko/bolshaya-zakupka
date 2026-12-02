import { runtime } from "../../../server/config.mjs";
import { redirect } from "../../../server/http.mjs";
import { authorized } from "../../../server/security.mjs";
import { termsPage } from "../../../server/terms.mjs";

export function GET(request: Request) {
  const { config, store } = runtime();
  if (!authorized(request, config)) return redirect("/admin");
  return termsPage(config, store.settings(), true);
}

import { runtime } from "../../../server/config.mjs";
import { notice } from "../../../server/http.mjs";
import { sameOrigin } from "../../../server/security.mjs";
import { validEmail } from "../../../server/store.mjs";
import { mailOptions } from "../../../server/mail.mjs";

export async function POST(request: Request) {
  const { store, config } = runtime();
  if (!sameOrigin(request, config)) return new Response(null, { status: 403 });
  if (!mailOptions(config, store.settings())) return notice("Восстановление по email недоступно", "Если вы привязали покупку к Telegram, откройте /orders у бота.");
  const email = String((await request.formData()).get("email") || "").trim().toLowerCase();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  if (validEmail(email) && store.allow("recover-ip:" + ip, 10, 600_000) && store.allow("recover:" + email, 3, 3600_000)) {
    store.recoverEmail(email);
  }
  return notice("Запрос принят", "Если на этот адрес оформляли покупку, вы получите письмо со ссылкой.");
}

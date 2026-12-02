import { runtime } from "../../../server/config.mjs";
import { notice } from "../../../server/http.mjs";
import { sameOrigin } from "../../../server/security.mjs";
import { mailOptions } from "../../../server/mail.mjs";

export async function POST(request: Request) {
  const { config, store } = runtime();
  if (!sameOrigin(request, config)) return new Response(null, { status: 403 });
  if (!mailOptions(config, store.settings())) return new Response("Почта пока недоступна", { status: 503 });
  const form = await request.formData();
  const token = form.get("order");
  if (typeof token !== "string" || !/^[\w-]{32}$/.test(token)) return new Response(null, { status: 404 });
  return store.addBuyerEmail(token, String(form.get("email") || "").trim())
    ? notice("Письмо в очереди", "Отправим книгу на указанный email.", `/order?order=${token}`)
    : notice("Не удалось добавить email", "Проверьте адрес или вернитесь к заказу.", `/order?order=${token}`);
}

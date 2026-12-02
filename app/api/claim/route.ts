import { runtime } from "../../../server/config.mjs";
import { redirect } from "../../../server/http.mjs";
import { sameOrigin } from "../../../server/security.mjs";

export async function POST(request: Request) {
  const { config, store } = runtime();
  if (!sameOrigin(request, config)) return new Response(null, { status: 403 });
  if (!/^[A-Za-z0-9_]{5,32}$/.test(config.telegramUsername || "") || !config.telegramToken) return new Response(null, { status: 503 });
  const order = store.byToken((await request.formData()).get("order"), "buyer");
  if (!order || order.test || order.telegram_id || !["paid", "pending"].includes(order.status)) {
    return new Response("Заказ не найден или уже привязан", { status: 404 });
  }
  if (!store.allow("claim:" + order.id, 5, 600_000)) return new Response("Попробуйте позже", { status: 429 });
  return redirect(`https://t.me/${config.telegramUsername}?start=claim_${store.grant(order.id, "claim", 30 * 60_000)}`);
}

import { runtime } from "../../../server/config.mjs";
import { downloadResponse } from "../../../server/files.mjs";
import { syncKassa } from "../../../server/payments.mjs";
import { privateHeaders } from "../../../server/security.mjs";

export async function GET(request: Request) {
  const { config, store } = runtime();
  const token = new URL(request.url).searchParams.get("order");
  const order = store.byToken(token, "buyer") ?? store.byToken(token, "download");
  if (order?.provider === "yookassa" && order.status === "paid") {
    if (!config.yooKassaKey || !config.yooKassaShopId) return new Response("Проверка оплаты недоступна", { status: 503, headers: privateHeaders });
    try { await syncKassa(store, config, order); }
    catch { return new Response("Проверка оплаты недоступна", { status: 503, headers: privateHeaders }); }
  }
  return downloadResponse(store, token);
}

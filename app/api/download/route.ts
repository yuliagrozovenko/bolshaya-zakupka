import { runtime } from "../../../server/config.mjs";
import { downloadBlock, downloadManifest, downloadResponse } from "../../../server/files.mjs";
import { syncKassa } from "../../../server/payments.mjs";
import { privateHeaders } from "../../../server/security.mjs";

export async function GET(request: Request) {
  const { config, store } = runtime();
  const params = new URL(request.url).searchParams;
  if (params.has("ticket")) {
    return downloadBlock(store, params.get("ticket"), Number(params.get("offset") ?? NaN), Number(params.get("length") ?? NaN));
  }
  const token = params.get("order");
  const order = store.byToken(token, "buyer") ?? store.byToken(token, "download");
  if (order?.provider === "yookassa" && order.status === "paid") {
    if (!config.yooKassaKey || !config.yooKassaShopId) return new Response("Проверка оплаты недоступна", { status: 503, headers: privateHeaders });
    try { await syncKassa(store, config, order); }
    catch { return new Response("Проверка оплаты недоступна", { status: 503, headers: privateHeaders }); }
  }
  if (params.get("manifest") === "1") {
    return downloadManifest(store, store.byToken(token, "buyer") ?? store.byToken(token, "download"));
  }
  return downloadResponse(store, token);
}

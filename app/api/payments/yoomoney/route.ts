import { runtime } from "../../../../server/config.mjs";
import { moneyNotice } from "../../../../server/payments.mjs";
import { paymentConfig } from "../../../../server/payment-settings.mjs";
import { parsedParams } from "../../../../server/security.mjs";
import { orderIdValid } from "../../../../server/store.mjs";

export async function POST(request: Request) {
  const { store, config } = runtime();
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    return new Response(null, { status: 415 });
  }
  const raw = await request.text();
  const params = parsedParams(raw);
  const label = params?.get("label");
  const id = label?.startsWith("bz_") ? label.slice(3) : "";
  const order = orderIdValid(id) ? store.order(id) : undefined;
  const profile = paymentConfig(config, store, params?.get("test_notification") !== "true" && order?.provider === "yoomoney" ? id : null);
  const result = moneyNotice(raw, profile.yooMoneySecret);
  if (result === undefined) return new Response(null, { status: 403 });
  if (result) store.receivePayment(result);
  return new Response("OK");
}

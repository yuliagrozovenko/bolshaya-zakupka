import { runtime } from "../../../../server/config.mjs";
import { moneyNotice } from "../../../../server/payments.mjs";

export async function POST(request: Request) {
  const { store, config } = runtime();
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    return new Response(null, { status: 415 });
  }
  const result = moneyNotice(await request.text(), config.yooMoneySecret);
  if (result === undefined) return new Response(null, { status: 403 });
  if (result) store.receivePayment(result);
  return new Response("OK");
}

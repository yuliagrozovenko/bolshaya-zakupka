import { runtime } from "../../../../server/config.mjs";
import { syncKassa } from "../../../../server/payments.mjs";
import { orderIdValid } from "../../../../server/store.mjs";

export async function POST(request: Request) {
  const { store, config } = runtime();
  const data = await request.json().catch(() => null);
  const id = data?.event === "refund.succeeded" ? data?.object?.payment_id : data?.object?.id;
  if (!orderIdValid(id)) return new Response(null, { status: 400 });
  const order = store.byRemoteId("yookassa", id);
  if (order) await syncKassa(store, config, order);
  return new Response("OK");
}

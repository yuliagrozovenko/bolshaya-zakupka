import { env } from "cloudflare:workers";
import { bookKey, orderStatus, readonlyHeaders } from "../../../lib/checkout";

export async function GET(request: Request) {
  const orderId = new URL(request.url).searchParams.get("order") ?? undefined;
  const status = await orderStatus(orderId);
  const headers = readonlyHeaders();
  if (status === "test-paid") {
    return new Response("Тестовая оплата подтверждена. Сценарий скачивания работает.", {
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": "attachment; filename=checkout-test.txt" },
    });
  }
  if (status !== "paid") return new Response("Доступ к скачиванию закрыт", { status: 403, headers });
  const book = await (env as Cloudflare.Env).BUCKET!.get(bookKey);
  if (!book) return new Response("Файл временно недоступен", { status: 503, headers });

  const name = encodeURIComponent("Большая закупка — кулинарная книга.pdf");
  return new Response(book.body, { headers: {
    ...headers,
    "Content-Type": "application/pdf",
    "Content-Length": String(book.size),
    "Content-Disposition": `attachment; filename="bolshaya-zakupka.pdf"; filename*=UTF-8''${name}`,
  } });
}

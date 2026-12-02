import type { Metadata } from "next";
import { cookies } from "next/headers";
import { isOrderId, orderCookie, orderStatus } from "../../lib/checkout";
import { RefreshOrder } from "./refresh-order";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Ваш заказ — Большая закупка",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const copy = {
  paid: ["Книга ваша", "Оплата подтверждена. Скачайте PDF и сохраните его на устройстве."],
  "test-paid": ["Тестовая оплата подтверждена", "По кнопке можно скачать тестовый файл."],
  pending: ["Ждём подтверждения", "Если вы уже оплатили заказ, дождитесь подтверждения от ЮKassa. Страница обновится автоматически."],
  canceled: ["Платёж отменён", "Вы можете вернуться к книге и оплатить её заново."],
  refunded: ["Платёж возвращён", "Скачивание по этому заказу закрыто."],
  missing: ["Заказ не найден", "Откройте страницу возврата после оплаты или начните покупку со страницы книги."],
  unavailable: ["Не удалось проверить оплату", "Повторите проверку чуть позже. Если вы уже оплатили заказ, сохраните ссылку на эту страницу."],
  checkout: ["Не удалось открыть оплату", "Вернитесь к книге и повторите попытку."],
  email: ["Проверьте адрес почты", "Вернитесь к оформлению и укажите действующий адрес для чека."],
} as const;

export default async function OrderPage({ searchParams }: {
  searchParams: Promise<{ order?: string; error?: string }>;
}) {
  const params = await searchParams;
  const orderId = params.order ?? (await cookies()).get(orderCookie)?.value;
  const status = params.error === "checkout" || params.error === "email" ? params.error : await orderStatus(orderId);
  const [title, body] = copy[status];
  const paid = status === "paid" || status === "test-paid";
  const retry = status === "pending" || status === "unavailable";
  const sameOrder = isOrderId(orderId) ? `/order?order=${orderId}` : "/order";

  return (
    <main className="order-page">
      {status === "pending" && <RefreshOrder />}
      <article className="order-card" aria-live="polite">
        <p className="eyebrow">Большая закупка</p>
        <h1>{title}</h1>
        <p>{body}</p>
        <div className="order-actions">
          {paid && <a className="button button-primary" href={`/api/download?order=${orderId}`} download>
            {status === "paid" ? "Скачать книгу" : "Скачать тестовый файл"}
          </a>}
          {retry && <a className="button button-primary" href={sameOrder}>Проверить ещё раз</a>}
          <a className="text-link" href="/#buy">Вернуться к книге</a>
        </div>
      </article>
    </main>
  );
}

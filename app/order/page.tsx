import type { Metadata } from "next";
import { cookies } from "next/headers";
import { runtime } from "../../server/config.mjs";
import { syncKassa } from "../../server/payments.mjs";
import { RefreshOrder } from "./refresh-order";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Ваш заказ — Большая закупка",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const copy = {
  paid: ["Книга ваша", "Оплата подтверждена. PDF можно скачать сейчас или вернуться по ссылке на этот заказ."],
  test: ["Тестовая оплата подтверждена", "По кнопке можно скачать тестовый файл."],
  pending: ["Ждём подтверждения оплаты", "Когда платёж подтвердится, на этой странице появится кнопка скачивания."],
  refunded: ["Платёж возвращён", "Скачивание по этому заказу закрыто."],
  missing: ["Заказ не найден", "Откройте ссылку из письма или восстановите доступ по email."],
  expired: ["Платёж пока не найден", "Если деньги были списаны, сохраните ссылку на заказ и свяжитесь с продавцом."],
} as const;

export default async function OrderPage({ searchParams }: {
  searchParams: Promise<{ order?: string }>;
}) {
  const { config, store } = runtime();
  const input = (await searchParams).order ?? (await cookies()).get("zakupka_order")?.value;
  const token = typeof input === "string" && /^[\w-]{32}$/.test(input) ? input : undefined;
  let order = store.byToken(token, "buyer");
  if (order?.provider === "yookassa" && order.status === "pending") {
    await syncKassa(store, config, order).catch(() => undefined);
    order = store.byToken(token, "buyer");
  }
  const status = order?.status === "paid" ? order.test ? "test" : "paid"
    : order?.status === "refunded" ? "refunded"
    : order?.status === "pending" ? (order.expires_at <= Date.now() ? "expired" : "pending") : "missing";
  const [title, body] = copy[status];
  const paid = status === "paid" || status === "test";
  const support = store.settings().support;
  return (
    <main className="order-page">
      {status === "pending" && <RefreshOrder />}
      <article className="order-card" aria-live="polite">
        <p className="eyebrow">Большая закупка</p>
        <h1>{title}</h1>
        <p>{body}</p>
        {support && status === "expired" && <p>{support}</p>}
        <div className="order-top-actions">
          {paid && <a className="button button-primary" href={`/api/download?order=${token}`} download>
            {status === "test" ? "Скачать тестовый файл" : "Скачать книгу"}
          </a>}
          {token && config.telegramToken && config.telegramUsername && !order?.telegram_id
            && (status === "pending" || status === "paid") && (
            <form method="post" action="/api/claim">
              <input type="hidden" name="order" value={token} />
              <button type="submit" className="button button-outline">Получить в Telegram</button>
            </form>
          )}
          {status === "pending" && <a className="text-link" href={`/order?order=${token}`}>Проверить оплату</a>}
        </div>
        {paid && !order?.email && config.smtpUrl && config.smtpFrom && (
          <form className="purchase-form" action="/api/order-email" method="post">
            <input type="hidden" name="order" value={token} />
            <label className="receipt-email">
              <span>Email для доставки книги</span><input type="email" name="email" required autoComplete="email" maxLength={254} />
            </label>
            <button type="submit" className="button button-outline">Отправить на email</button>
          </form>
        )}
        <div className="order-links">
          <a className="text-link" href="/recover">Восстановить по email</a>
          <a className="text-link" href="/#buy">Вернуться к книге</a>
        </div>
      </article>
    </main>
  );
}

import { runtime } from "../../server/config.mjs";
import { mailOptions } from "../../server/mail.mjs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Восстановить доступ — Большая закупка" };

export default function RecoverPage() {
  const { config, store } = runtime();
  const available = Boolean(mailOptions(config, store.settings()));
  return (
    <main className="order-page">
      <article className="order-card">
        <p className="eyebrow">Большая закупка</p>
        <h1>{available ? "Восстановить доступ" : "Восстановление по email недоступно"}</h1>
        <p>{available ? "Введите email из заказа. Если оплата прошла, пришлём ссылку на книгу."
          : "Откройте последний заказ на устройстве, с которого платили. Заказы, привязанные к боту, доступны в Telegram по команде /orders."}</p>
        {available ? <form className="purchase-form" action="/api/recover" method="post">
          <label className="receipt-email">
            <span>Ваш email</span><input type="email" name="email" required autoComplete="email" maxLength={254} />
          </label>
          <button type="submit" className="button button-primary">Отправить ссылку</button>
        </form> : <a className="button button-primary" href="/order">Открыть последний заказ</a>}
        <a className="text-link resume-link" href="/">Вернуться к книге</a>
      </article>
    </main>
  );
}

export default function RecoverPage() {
  return (
    <main className="order-page">
      <article className="order-card">
        <p className="eyebrow">Большая закупка</p>
        <h1>Восстановить доступ</h1>
        <p>Введите email из заказа. Если оплата прошла, пришлём ссылку на книгу.</p>
        <form className="purchase-form" action="/api/recover" method="post">
          <label className="receipt-email">
            <span>Ваш email</span><input type="email" name="email" required autoComplete="email" maxLength={254} />
          </label>
          <button type="submit" className="button button-primary">Отправить ссылку</button>
        </form>
        <a className="text-link resume-link" href="/">Вернуться к книге</a>
      </article>
    </main>
  );
}

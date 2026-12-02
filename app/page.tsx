import { runtime } from "../server/config.mjs";
import { webMethods } from "../server/payments.mjs";
import { menu } from "./menu";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { config, store } = runtime();
  const settings = store.settings();
  const methods = webMethods(config, settings);
  const price = new Intl.NumberFormat("ru-RU").format(settings.rubles) + "\u00a0₽";

  return (
    <>
      <a className="skip" href="#main">К содержанию</a>
      <header className="top">
        <div className="shell top-inner">
          <a className="brand" href="#" aria-label="Большая закупка. На главную">
            <span className="brand-mark" aria-hidden="true">✦</span> Большая закупка
          </a>
          <nav aria-label="Разделы страницы">
            <a href="#inside">Что внутри</a>
            <a href="#menu">Меню</a>
          </nav>
          <a className="button button-outline" href="#buy">Купить книгу</a>
        </div>
      </header>

      <main id="main">
        <section className="hero shell" aria-labelledby="book-title">
          <div className="hero-copy">
            <p className="eyebrow hero-label"><span aria-hidden="true"></span> Электронная книга рецептов</p>
            <h1 id="book-title">Большая <em>закупка</em></h1>
            <p className="hero-lead">Около 20 заготовок и 2–3 недели свободы от кухни.</p>
            <p className="hero-description">Выделите два дня по 3–4 часа на готовку без суеты. Потом собирайте обеды и ужины за 10 минут.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="#buy">Купить книгу <span className="button-divider"></span> {price}</a>
              <a className="text-link" href="#inside">Заглянуть внутрь</a>
            </div>
          </div>
          <figure className="hero-photo">
            <img src="/media/hero.webp" alt="На кухонном столе разложены домашние заготовки из книги" width="975" height="1300" fetchPriority="high" />
          </figure>
        </section>

        <section className="numbers" aria-label="Закупка в цифрах">
          <dl className="shell metrics">
            <div><dt>заготовок</dt><dd>≈20</dd></div>
            <div><dt>еды из одной закупки</dt><dd>2–3 <small>недели</small></dd></div>
            <div><dt>на сборку обеда или ужина</dt><dd>10 <small>минут</small></dd></div>
          </dl>
        </section>

        <section id="inside" className="shell section inside">
          <div className="inside-top">
            <div>
              <p className="eyebrow">Что внутри</p>
              <h2>Готовьте впрок.<br /><em>Освободите будни.</em></h2>
            </div>
            <div className="inside-intro">
              <p>Меню из творога, курицы, говядины и фарша. К нему прилагаются список продуктов, рецепты и советы, как организовать работу и использовать духовку и другую технику, чтобы освободить руки.</p>
              <p>Заготовки помогают чаще есть овощи и творог, чередовать разные виды мяса и реже делать спонтанные покупки на голодный желудок.</p>
            </div>
          </div>
          <div className="stories">
            <article className="story">
              <img src="/media/skewers.webp" width="650" height="540" alt="Куриные шашлычки с шампиньонами и перцем" loading="lazy" />
              <div>
                <h3>7 блюд из курицы</h3>
                <p>Кости идут на бульоны и супы, голени, бёдра и крылья — в маринад, филе — на шпажки и котлеты. Полчаса активной работы — и заготовки на 17 приёмов пищи готовы.</p>
              </div>
            </article>
            <article className="story">
              <img src="/media/syrniki.webp" width="650" height="540" alt="Готовые румяные сырники на тарелке" loading="lazy" />
              <div>
                <h3>Завтраки без спешки</h3>
                <p>Сырники и творожную запеканку можно запечь, пожарить или разогреть. Утром останется время на любимые привычки и объятия с близкими.</p>
              </div>
            </article>
          </div>
        </section>

        <section id="menu" className="menu-section section">
          <div className="shell menu-layout">
            <div>
              <p className="eyebrow">Пример закупки</p>
              <h2>Что получилось<br /> <em>из одной закупки</em></h2>
              <p className="menu-intro">Завтраки, обеды и ужины на 2–3 недели. Откройте список, чтобы посмотреть, сколько получилось каждого блюда.</p>
              <aside className="budget" aria-label="Расходы на продукты">
                <span>≈20 000 ₽</span>
                <p>На продукты в этой закупке. Аналогичные полуфабрикаты и готовая еда обошлись бы на 15–20 тыс. ₽ дороже по оценке автора.</p>
              </aside>
            </div>
            <div className="menu-details">
              <p className="menu-note">Объём заготовок без учёта бакалеи</p>
              {menu.map(({ name, items }) => (
                <details name="book-menu" key={name}>
                  <summary>
                    <span>{name}</span>
                    <span className="details-toggle" aria-hidden="true"></span>
                  </summary>
                  <dl className="dish-list">
                    {items.map(([dish, amount]) => (
                      <div key={dish}>
                        <dt>{dish}</dt>
                        <dd>{amount}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="buy" className="purchase" aria-labelledby="purchase-title">
          <div className="shell purchase-inner">
            <div className="purchase-visual">
              <img src="/media/cover.webp" height="750" width="530" alt="Обложка кулинарной книги «Большая закупка»" />
            </div>
            <div className="purchase-copy">
              <p className="eyebrow">Электронная книга · PDF · 16 страниц</p>
              <h2 id="purchase-title">Большая <em>закупка</em></h2>
              <p>Рецепты, меню и список продуктов для домашних заготовок. После подтверждения оплаты здесь откроется скачивание PDF.</p>
              <strong className="price">{price}</strong>
              <form className="purchase-form" action="/api/checkout" method="post">
                {methods.length > 0 && (config.smtpUrl && config.smtpFrom
                  || (config.receiptMode === "yookassa" && methods.some((method) => method.name === "card"))) && (
                  <label className="receipt-email">
                    <span>{config.smtpUrl ? "Email для книги и восстановления доступа" : "Email для чека ЮKassa"}</span>
                    <input type="email" name="email" autoComplete="email" maxLength={254} />
                  </label>
                )}
                {methods.map(method => <button key={method.name} className="button button-primary"
                  type="submit" name="method" value={method.name}>{method.label}</button>)}
              </form>
              {!methods.length && <p className="payment-note">Онлайн-оплата пока недоступна.</p>}
              <a className="text-link resume-link" href="/order">Проверить последний заказ</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="footer">
        <div className="shell">
          <a className="brand" href="#"><span className="brand-mark" aria-hidden="true">✦</span> Большая закупка</a>
          <span>Кулинарная книга в PDF</span>
        </div>
      </footer>
    </>
  );
}

import type { Metadata } from "next";
import Script from "next/script";
import { runtime } from "../server/config.mjs";
import { mailOptions } from "../server/mail.mjs";
import { webMethods } from "../server/payments.mjs";
import { paymentConfig } from "../server/payment-settings.mjs";
import { termsLink } from "../server/terms.mjs";
import { menu } from "./menu";

export const dynamic = "force-dynamic";

const bookName = "Большая закупка";
const title = "Большая закупка — книга рецептов домашних заготовок";
const description = "Книга домашних заготовок впрок в PDF. Около 20 блюд, меню и список покупок на 2–3 недели. Скачайте книгу сразу после оплаты.";

export function generateMetadata(): Metadata {
  const { config, store } = runtime();
  const marketing = store.settings().marketing;
  const canonical = new URL("/", config.origin).href;
  const image = new URL("/media/share-book.jpg", canonical).href;
  const publicSite = canonical.startsWith("https://");
  return {
    title, description, alternates: { canonical },
    robots: { index: publicSite, follow: publicSite, googleBot: { index: publicSite, follow: publicSite, "max-image-preview": "large" } },
    verification: { yandex: marketing?.yandex || undefined, google: marketing?.google || undefined },
    openGraph: {
      type: "website", locale: "ru_RU", url: canonical, siteName: bookName, title, description,
      images: [{ url: image, width: 1200, height: 630, alt: "Большая закупка. Кулинарная книга домашних заготовок" }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function Home() {
  const { config, store } = runtime();
  const settings = store.settings();
  const payment = paymentConfig(config, store);
  const methods = webMethods(payment, settings);
  const defaultMethod = methods.find((method) => method.name === "wallet_card")?.name ?? methods[0]?.name;
  const mailReady = Boolean(mailOptions(config, settings));
  const receiptEmail = payment.receiptMode === "yookassa" && methods.some((method) => method.name === "card");
  const price = new Intl.NumberFormat("ru-RU").format(settings.rubles) + "\u00a0₽";
  const tracking = settings.marketing?.counter;
  const privacy = settings.marketing?.policyUrl;
  const terms = termsLink(config, settings);
  const bot = config.telegramUsername;
  const supportLink = bot && /^[a-z\d_]{5,32}$/i.test(bot) ? `https://t.me/${bot}?start=support` : undefined;
  const url = new URL("/", config.origin).href;
  const product = {
    "@context": "https://schema.org",
    "@type": ["Product", "Book"],
    "@id": url + "#pdf-book",
    name: bookName, url, description,
    image: new URL("/media/cover.webp", url).href,
    bookFormat: "https://schema.org/EBook",
    inLanguage: "ru",
    numberOfPages: 16,
    offers: {
      "@type": "Offer", url: url + "#buy", price: settings.rubles, priceCurrency: "RUB",
      availability: "https://schema.org/InStock",
    },
  };

  return (
    <>
      {methods.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: JSON.stringify(product).replace(/</g, "\\u003c"),
      }} />}
      <a className="skip" href="#main">К содержанию</a>
      <header className="top">
        <div className="shell top-inner">
          <a className="brand" href="#" aria-label="Большая закупка. На главную">
            Большая закупка
          </a>
          <nav className="desktop-nav" aria-label="Разделы книги">
            <a href="#inside">Что в книге</a>
            <a href="#menu">Меню</a>
          </nav>
          <details className="mobile-nav">
            <summary>Разделы</summary>
            <nav aria-label="Разделы книги">
              <a href="#inside">Что в книге</a>
              <a href="#menu">Меню</a>
            </nav>
          </details>
          <a className="button button-outline header-buy" href="#buy" aria-label="Купить книгу">Купить</a>
        </div>
      </header>

      <main id="main">
        <section className="hero shell" aria-labelledby="book-title">
          <div className="hero-copy">
            <p className="eyebrow">Кулинарная книга в PDF</p>
            <h1 id="book-title">Большая <span>закупка</span></h1>
            <p className="hero-lead">Домашние заготовки на 2–3 недели</p>
            <p className="hero-description">Выделите два дня по 3–4 часа на готовку впрок. Потом собирайте обеды и ужины за 10 минут.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="#buy">Купить книгу <span className="button-divider"></span> {price}</a>
              <a className="text-link" href="#inside">Что в книге</a>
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
              <h2>Меню и рецепты для заготовок</h2>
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
              <h2>Что получилось из одной закупки</h2>
              <p className="menu-intro">Завтраки, обеды и ужины на 2–3 недели. Откройте раздел, чтобы посмотреть блюда и количество порций.</p>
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
              <p className="eyebrow">PDF · 16 страниц</p>
              <h2 id="purchase-title">Купить книгу</h2>
              <p>После оплаты откроется страница скачивания.{mailReady
                ? " Чтобы получить ссылку на книгу и восстановить доступ позже, укажите email."
                : " Доставка по email пока недоступна."}</p>
              <strong className="price">{price}</strong>
              {methods.length > 0 && <form className="purchase-form" action="/api/checkout" method="post">
                {tracking && <input type="hidden" name="advertising" />}
                {(mailReady || receiptEmail) && (
                  <label className="receipt-email">
                    <span>{mailReady ? "Email для доставки книги (по желанию)" : "Email для чека"}</span>
                    {receiptEmail && <span>При оплате через ЮKassa email обязателен для чека.</span>}
                    <input type="email" name="email" autoComplete="email" maxLength={254} />
                  </label>
                )}
                <fieldset className="payment-methods">
                  <legend>Способ оплаты</legend>
                  {methods.map(method => <label key={method.name}>
                    <input type="radio" name="method" value={method.name} defaultChecked={defaultMethod === method.name} />
                    <span>{method.label}</span>
                  </label>)}
                </fieldset>
                {terms && <p className="payment-note">Оплачивая заказ, вы принимаете <a className="text-link" href={terms}>условия покупки</a>.</p>}
                <button className="button button-primary" type="submit">Перейти к оплате</button>
              </form>}
              {!methods.length && <p className="payment-note">Онлайн-оплата пока недоступна</p>}
              <a className="text-link resume-link" href="/order">Открыть последний заказ</a>
            </div>
          </div>
        </section>
        <section id="faq" className="shell section faq">
          <h2>Вопросы о книге и покупке</h2>
          <div className="faq-items">
            <details><summary>Что входит в PDF-книгу?</summary>
              <p>Меню домашних заготовок из творога, курицы, говядины и фарша, список продуктов, рецепты и план работы на два дня.</p>
            </details>
            <details><summary>Как скачать книгу после оплаты?</summary>
              <p>После подтверждения оплаты появится кнопка «Скачать книгу». Если закроете страницу, вернитесь к своему заказу с того же устройства.</p>
            </details>
            <details><summary>Можно ли открыть PDF на телефоне?</summary>
              <p>Да. Скачайте PDF и откройте его в приложении для чтения документов. Книгу можно сохранить на устройстве.</p>
            </details>
          </div>
        </section>
      </main>
      <footer className="footer">
        <div className="shell">
          <a className="brand" href="#">Большая закупка</a>
          <span>Кулинарная книга в PDF</span>
          <div className="footer-links">
            {supportLink && <a className="text-link" href={supportLink}>Поддержка в Telegram</a>}
            {terms && <a className="text-link" href={terms}>Условия покупки</a>}
            {privacy && <a className="text-link" href={privacy}>Политика конфиденциальности</a>}
            {tracking && <button className="text-link analytics-settings" type="button" data-analytics-settings hidden>Настройки аналитики</button>}
          </div>
        </div>
      </footer>
      {tracking && (
        <>
          <aside className="analytics-prompt" aria-label="Аналитика сайта" data-metrika={tracking} hidden>
            <p>Разрешить Яндекс Метрике измерять посещения сайта и покупки?</p>
            <div className="analytics-actions">
              <button className="button button-primary" type="button" data-analytics-consent="allow">Разрешить</button>
              <button className="button button-outline" type="button" data-analytics-consent="deny">Отклонить</button>
            </div>
          </aside>
          <Script src="/shop-metrika.js" strategy="afterInteractive" />
        </>
      )}
    </>
  );
}

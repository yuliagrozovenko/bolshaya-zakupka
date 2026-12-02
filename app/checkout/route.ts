import { runtime } from "../../server/config.mjs";
import { esc, html, redirect } from "../../server/http.mjs";
import { moneyFormFields, webMethods, yooMoneyForm } from "../../server/payments.mjs";
import { paymentConfig } from "../../server/payment-settings.mjs";

export function GET(request: Request) {
  const { config: baseConfig, store } = runtime();
  const query = new URL(request.url).searchParams;
  const token = query.get("order") || "";
  const order = store.byToken(token, "buyer");
  if (!order) return redirect("/order");
  const orderUrl = "/order?" + new URLSearchParams({ order: token, method: query.get("method") === "wallet" ? "wallet" : "wallet_card" });
  if (order.provider !== "yoomoney" || order.status !== "pending" || order.expires_at <= Date.now()) return redirect(orderUrl);
  const config = paymentConfig(baseConfig, store, order.id);
  const method = webMethods(config, store.settings()).find((item) =>
    item.name === query.get("method") && (item.name === "wallet" || item.name === "wallet_card"));
  if (!method) return redirect(orderUrl);

  const inputs = Object.entries(moneyFormFields(order, config, token, method.name)).map(([key, value]) =>
    `<input type="hidden" name="${esc(key)}" value="${esc(value)}">`).join("");
  const total = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(order.amount / 100);
  return html(`<main class="panel"><p class="caption">Большая закупка</p><h1>Оплата книги</h1>
    <p>К оплате <strong>${total}&nbsp;₽</strong> · ${esc(method.label)}</p>
    <form method="post" action="${yooMoneyForm}">${inputs}<button>Продолжить в ЮMoney</button></form>
    <p><a href="${esc(orderUrl)}">Открыть страницу заказа</a></p></main>`);
}

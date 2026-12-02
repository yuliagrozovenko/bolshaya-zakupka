import { runtime } from "../../../server/config.mjs";
import { beginKassa, moneyFormFields, webMethods, yooMoneyForm } from "../../../server/payments.mjs";
import { esc, html, notice, redirect } from "../../../server/http.mjs";
import { privateHeaders, sameOrigin, secure } from "../../../server/security.mjs";
import { validEmail } from "../../../server/store.mjs";

export async function POST(request: Request) {
  const { config, store } = runtime();
  const methods = webMethods(config, store.settings());
  if (!methods.length) return new Response("Оплата пока недоступна", { status: 503, headers: privateHeaders });
  if (!sameOrigin(request, config)) return new Response(null, { status: 403, headers: privateHeaders });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  if (!store.allow("checkout:" + ip, 20, 600_000)) return new Response("Попробуйте позже", { status: 429 });
  try {
    const form = await request.formData();
    const method = String(form.get("method") ?? "");
    const email = String(form.get("email") ?? "").trim();
    if (!methods.some((entry) => entry.name === method)) return notice("Выберите способ оплаты", "Этот способ сейчас недоступен.", "/#buy");
    const provider = method === "card" ? "yookassa" : "yoomoney";
    if ((email && !validEmail(email)) || (!email && provider === "yookassa" && config.receiptMode === "yookassa")) {
      return notice("Проверьте email", "Укажите действующий адрес для доставки или чека.", "/#buy");
    }
    const { order, token } = store.createOrder({ provider, email: email || null,
      test: provider === "yookassa" && config.yooKassaMode === "test" });
    const cookie = { "Set-Cookie": `zakupka_order=${token}; Path=/; Max-Age=2592000; SameSite=Lax; HttpOnly${secure(config)}` };
    if (provider === "yookassa") return redirect(await beginKassa(store, config, order, token), cookie);

    const inputs = Object.entries(moneyFormFields(order, config, token, method)).map(([key, value]) =>
      `<input type="hidden" name="${esc(key)}" value="${esc(value)}">`).join("");
    const total = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(order.amount / 100);
    return html(`<main class="panel"><p class="caption">Большая закупка</p><h1>Оплата книги</h1>
      <p>К оплате <strong>${total}&nbsp;₽</strong>. Завершите платёж на странице ЮMoney.</p>
      <form method="post" action="${yooMoneyForm}">${inputs}<button>Продолжить в ЮMoney</button></form>
      <p><a href="/order?order=${token}">Страница заказа</a></p></main>`, 200, cookie);
  } catch {
    return notice("Не удалось открыть оплату", "Вернитесь к книге и повторите попытку.", "/#buy");
  }
}

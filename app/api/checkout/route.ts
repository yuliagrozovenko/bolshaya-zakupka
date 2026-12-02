import { runtime } from "../../../server/config.mjs";
import { beginKassa, webMethods } from "../../../server/payments.mjs";
import { notice, redirect } from "../../../server/http.mjs";
import { privateHeaders, sameOrigin, secure } from "../../../server/security.mjs";
import { validEmail } from "../../../server/store.mjs";
import { readAttribution } from "../../../server/marketing.mjs";
import { paymentConfig } from "../../../server/payment-settings.mjs";

export function GET() {
  return redirect("/order");
}

export async function POST(request: Request) {
  const { config: baseConfig, store } = runtime();
  if (!sameOrigin(request, baseConfig)) return new Response(null, { status: 403, headers: privateHeaders });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown";
  if (!store.allow("checkout:" + ip, 20, 600_000)) return new Response("Попробуйте позже", { status: 429 });
  try {
    const form = await request.formData();
    const config = paymentConfig(baseConfig, store);
    const settings = store.settings();
    const methods = webMethods(config, settings);
    if (!methods.length) return new Response("Оплата пока недоступна", { status: 503, headers: privateHeaders });
    const method = String(form.get("method") ?? "");
    const email = String(form.get("email") ?? "").trim();
    if (!methods.some((entry) => entry.name === method)) return notice("Выберите способ оплаты", "Этот способ сейчас недоступен.", "/#buy");
    const provider = method === "card" ? "yookassa" : "yoomoney";
    if ((email && !validEmail(email)) || (!email && provider === "yookassa" && config.receiptMode === "yookassa")) {
      return notice("Проверьте email", "Укажите действующий адрес для доставки или чека.", "/#buy");
    }
    const { order, token } = store.createOrder({ provider, email: email || null, paymentProfileId: config.paymentProfileId,
      attribution: readAttribution(form.get("advertising"), settings.marketing?.counter),
      test: provider === "yookassa" && config.yooKassaMode === "test" });
    const cookie = { "Set-Cookie": `zakupka_order=${token}; Path=/; Max-Age=2592000; SameSite=Lax; HttpOnly${secure(config)}` };
    if (provider === "yookassa") return redirect(await beginKassa(store, config, order, token), cookie);

    return redirect("/checkout?" + new URLSearchParams({ order: token, method }), cookie);
  } catch {
    return notice("Не удалось открыть оплату", "Вернитесь к книге и повторите попытку.", "/#buy");
  }
}

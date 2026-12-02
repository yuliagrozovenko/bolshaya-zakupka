import { getCheckoutConfig, orderCookie, readonlyHeaders, startOrder } from "../../../lib/checkout";

function redirectToOrder(origin: string, error: string) {
  const target = new URL("/order", origin);
  target.searchParams.set("error", error);
  return new Response(null, { status: 303, headers: { ...readonlyHeaders(), Location: target.href } });
}

export async function POST(request: Request) {
  const { ready, origin, mode, receipt } = await getCheckoutConfig();
  if (!ready || !origin || !mode) return new Response("Оплата пока недоступна", { status: 503, headers: readonlyHeaders() });
  if (request.headers.get("Origin") !== origin) return new Response(null, { status: 403, headers: readonlyHeaders() });

  try {
    const input = receipt ? (await request.formData()).get("email") : undefined;
    const email = typeof input === "string" ? input.trim() : undefined;
    if (receipt && (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return redirectToOrder(origin, "email");
    }

    const order = await startOrder(origin, mode, email, receipt);
    return new Response(null, { status: 303, headers: {
      ...readonlyHeaders(),
      Location: order.confirmationUrl,
      "Set-Cookie": `${orderCookie}=${order.order}; Path=/; Max-Age=2592000; SameSite=Lax; Secure; HttpOnly`,
    } });
  } catch {
    return redirectToOrder(origin, "checkout");
  }
}

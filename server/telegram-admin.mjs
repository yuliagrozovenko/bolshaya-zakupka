const providers = { yoomoney: "ЮMoney", yookassa: "ЮKassa", stars: "Telegram Stars" };
const numbers = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

function price(amount, currency) {
  return currency === "RUB" ? `${numbers.format(amount / 100)} ₽` : `${numbers.format(amount)} Stars`;
}

export function paymentAlert(label, order) {
  return `${label} · ${price(order.amount, order.currency)} · ${providers[order.provider]}\nЗаказ ${order.id}`;
}

export function telegramSalesSummary(sales) {
  const rows = sales.map(({ total, currency, orders }) => `${price(total, currency)} · заказов ${orders}`);
  return "Продажи за последние 24 часа\n" + (rows.join("\n") || "Оплаченных заказов пока нет.");
}

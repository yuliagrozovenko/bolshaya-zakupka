export const menuGroups = [
  ["Работа магазина", [
    ["orders", "Заказы"], ["payments", "Платежи"], ["messages", "Поддержка"],
    ["delivery", "Доставка"], ["audit", "Журнал событий"],
  ]],
  ["Настройки", [
    ["billing", "Оплата"], ["book-file", "Файл книги"], ["terms", "Условия покупки"],
    ["config", "Доставка и контакты"], ["email", "Почта"],
    ["telegram-admins", "Telegram"], ["marketing", "SEO и реклама"],
  ]],
];

export const paymentTabs = [
  ["billing", "Цена на сайте"], ["yoomoney", "ЮMoney"], ["yookassa", "ЮKassa"], ["stars", "Telegram Stars"],
];
export const telegramTabs = [["telegram-admins", "Администраторы"], ["proxy", "Прокси"]];

export const tabNames = Object.fromEntries([...menuGroups.flatMap(([, items]) => items), ...paymentTabs, ...telegramTabs]);

export function tabForSection(section) {
  if (section === "payment-help") return "billing";
  if (Object.hasOwn(tabNames, section)) return section;
  if (section === "reply") return "messages";
  if (typeof section === "string" && section.startsWith("order-")) return "orders";
  return "";
}

export function activeGroupTab(tab) {
  if (paymentTabs.some(([id]) => id === tab)) return "billing";
  if (telegramTabs.some(([id]) => id === tab)) return "telegram-admins";
  return tab;
}

export function adminUrl(tab, query = {}) {
  const params = new URLSearchParams({ tab });
  for (const [key, value] of new URLSearchParams(query)) {
    if (key !== "tab") params.append(key, value);
  }
  return `/admin?${params}`;
}

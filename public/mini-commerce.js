const webapp = window.Telegram?.WebApp;
const pay = document.getElementById("pay");
const status = document.getElementById("status");
const form = document.getElementById("buy");
const orders = document.getElementById("orders");
const terms = document.getElementById("terms");
const refresh = document.getElementById("refresh");
const orderPages = document.getElementById("order-pages");
const sitePrice = document.getElementById("site-price");
const shop = document.getElementById("shop");
const openBot = document.getElementById("open-bot");
const supportLink = document.getElementById("support-link");
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
let currentPage = 0;
let expectedStars = 0;
let paying = false;
let listRequest = 0;
let awaitingOrder;

supportLink?.addEventListener("click", (event) => {
  if (!webapp?.openTelegramLink) return;
  event.preventDefault();
  webapp.openTelegramLink(supportLink.href);
});

async function api(action, values = {}) {
  if (!webapp?.initData) throw new Error("Откройте приложение через Telegram.");
  const response = await fetch("/api/mini", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, initData: webapp.initData, ...values }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      shop.hidden = true;
      if (openBot) openBot.hidden = false;
    }
    throw new Error(data.message);
  }
  return data;
}

function button(text, action) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "secondary";
  node.textContent = text;
  node.addEventListener("click", async () => {
    node.disabled = true;
    try { await action(); } catch (error) { status.textContent = error.message; }
    finally { node.disabled = false; }
  });
  return node;
}

async function list(page = currentPage) {
  const request = ++listRequest;
  const data = await api("list", { page });
  if (request !== listRequest) return;
  if (shop.hidden) status.textContent = "";
  shop.hidden = false;
  if (openBot) openBot.hidden = true;
  currentPage = data.page;
  expectedStars = data.stars;
  terms.hidden = !data.termsUrl;
  if (data.termsUrl) terms.href = data.termsUrl;
  const support = document.getElementById("support");
  support.textContent = data.support;
  support.hidden = !data.support;
  pay.disabled = paying || !data.ready;
  pay.textContent = data.ready ? `Оплатить ${number.format(data.stars)} Stars` : "Оплата пока недоступна";
  sitePrice.hidden = !data.ready;
  sitePrice.textContent = data.ready ? `Цена на сайте · ${number.format(data.rubles)} ₽` : "";
  form.elements.email.disabled = !data.ready || !data.emailReady;
  form.elements.email.closest("label").hidden = form.elements.email.disabled;
  form.elements.accepted.disabled = !data.ready;
  form.elements.accepted.closest("label").hidden = !data.ready;
  const confirmed = data.orders.find((order) => order.id === awaitingOrder && order.status !== "pending");
  if (confirmed) {
    status.textContent = confirmed.status === "paid" ? "Оплата подтверждена. Книга в списке покупок." : "Платёж возвращён.";
    awaitingOrder = undefined;
  }
  orders.replaceChildren();
  orderPages.replaceChildren();
  if (data.page > 0) orderPages.append(button("Новее", () => list(data.page - 1)));
  if (data.hasMore) orderPages.append(button("Раньше", () => list(data.page + 1)));
  if (!data.orders.length) orders.textContent = "Покупок пока нет.";
  for (const order of data.orders) {
    const row = document.createElement("article");
    row.className = "order-row";
    const date = new Date(order.date).toLocaleDateString("ru-RU");
    const label = { paid: "Оплачено", pending: "Ожидает оплаты", refunded: "Возврат" }[order.status] || "Заказ";
    const summary = document.createElement("div");
    summary.className = "order-summary";
    const amount = document.createElement("strong");
    amount.textContent = order.currency === "RUB" ? `${number.format(order.amount / 100)} ₽` : `${number.format(order.amount)} Stars`;
    const info = document.createElement("p");
    info.className = "field-hint";
    info.dataset.state = order.status;
    info.textContent = [label, date, ...(order.test ? ["Тест"] : [])].join(" · ");
    summary.append(amount, info);
    row.append(summary);
    if (order.status === "paid") {
      row.append(button(order.test ? "Скачать тестовый файл" : "Скачать книгу", async () => {
        const { url } = await api("download", { id: order.id });
        webapp.openLink(url);
      }));
      if (data.emailReady && !order.hasEmail) {
        const mailForm = document.createElement("form");
        const input = document.createElement("input");
        input.type = "email";
        input.autocomplete = "email";
        input.required = true;
        input.maxLength = 254;
        input.setAttribute("aria-label", "Email для доставки");
        input.placeholder = "Ваш email";
        const send = document.createElement("button");
        send.className = "secondary";
        send.textContent = "Отправить на email";
        mailForm.append(input, send);
        mailForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          send.disabled = true;
          try {
            const result = await api("email", { id: order.id, email: input.value });
            status.textContent = result.message;
            await list();
          } catch (error) { status.textContent = error.message; }
          finally { send.disabled = false; }
        });
        row.append(mailForm);
      }
    }
    orders.append(row);
  }
}

async function refreshOrders() {
  try { await list(); } catch (error) { status.textContent = error.message; }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (paying) return;
  paying = true;
  pay.disabled = true;
  status.textContent = "";
  try {
    const { invoiceUrl, orderId } = await api("buy", {
      expectedStars, email: form.elements.email.disabled ? "" : form.elements.email.value, accepted: form.elements.accepted.checked,
    });
    webapp.openInvoice(invoiceUrl, async (result) => {
      paying = false;
      currentPage = 0;
      const checking = result === "paid" || result === "pending";
      if (checking) awaitingOrder = orderId;
      status.textContent = checking
        ? "Проверяем оплату. Книга появится в списке покупок." : "Платёж не завершён.";
      await refreshOrders();
      if (awaitingOrder === orderId) {
        for (const delay of [2000, 5000, 10_000]) {
          setTimeout(() => { if (awaitingOrder === orderId) void refreshOrders(); }, delay);
        }
      }
    });
  } catch (error) {
    paying = false;
    await refreshOrders();
    status.textContent = error.message;
  }
});
refresh.addEventListener("click", () => void refreshOrders());
if (webapp?.initData) {
  webapp.ready();
  void refreshOrders();
} else {
  status.textContent = "Откройте приложение через Telegram.";
  if (openBot) openBot.hidden = false;
}

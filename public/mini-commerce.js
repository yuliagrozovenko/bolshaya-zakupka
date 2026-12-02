const webapp = window.Telegram?.WebApp;
const pay = document.getElementById("pay");
const status = document.getElementById("status");
const form = document.getElementById("buy");
const orders = document.getElementById("orders");
const terms = document.getElementById("terms");
const refresh = document.getElementById("refresh");

async function api(action, values = {}) {
  if (!webapp?.initData) throw new Error("Откройте приложение через Telegram.");
  const response = await fetch("/api/mini", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, initData: webapp.initData, ...values }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message);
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

async function list() {
  const data = await api("list");
  terms.hidden = !data.termsUrl;
  if (data.termsUrl) terms.href = data.termsUrl;
  document.getElementById("support").textContent = data.support;
  pay.disabled = !data.ready;
  pay.textContent = data.ready
    ? `Оплатить ${data.stars} ⭐ · цена на сайте ${data.rubles.toLocaleString("ru-RU")} ₽`
    : "Оплата пока недоступна";
  form.elements.email.disabled = !data.emailReady;
  form.elements.email.closest("label").hidden = !data.emailReady;
  orders.replaceChildren();
  if (!data.orders.length) orders.textContent = "Покупок пока нет.";
  for (const order of data.orders) {
    const row = document.createElement("div");
    row.className = "order-row";
    const date = new Date(order.date).toLocaleDateString("ru-RU");
    const label = { paid: "Оплачено", pending: "Ожидает оплаты", refunded: "Возврат" }[order.status] || "Заказ";
    const info = document.createElement("p");
    info.textContent = `${label} · ${date}`;
    row.append(info);
    if (order.status === "paid") {
      row.append(button(order.test ? "Скачать тестовый файл" : "Скачать книгу", async () => {
        const { url } = await api("download", { id: order.id });
        webapp.openLink(url);
      }));
      if (data.emailReady && !order.hasEmail) {
        const mailForm = document.createElement("form");
        const input = document.createElement("input");
        input.type = "email";
        input.required = true;
        input.maxLength = 254;
        input.setAttribute("aria-label", "Email для доставки");
        input.placeholder = "Ваш email";
        const send = document.createElement("button");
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
  pay.disabled = true;
  status.textContent = "";
  try {
    const { invoiceUrl } = await api("buy", { email: form.elements.email.value, accepted: form.elements.accepted.checked });
    webapp.openInvoice(invoiceUrl, async (result) => {
      status.textContent = result === "paid" || result === "pending"
        ? "Проверяем оплату. Книга появится в списке покупок." : "Платёж не завершён.";
      await refreshOrders();
      if (result === "paid" || result === "pending") {
        for (const delay of [2000, 5000, 10_000]) setTimeout(refreshOrders, delay);
      }
    });
  } catch (error) {
    pay.disabled = false;
    status.textContent = error.message;
  }
});
refresh.addEventListener("click", refreshOrders);
webapp?.ready();
void refreshOrders();

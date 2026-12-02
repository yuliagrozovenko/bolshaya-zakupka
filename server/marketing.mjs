export const purchaseGoal = "book_purchase";
const tags = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
const day = 86_400_000;
const zone = "Asia/Novosibirsk";
const formatDate = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
const digits = (value) => typeof value === "string" && /^\d{1,30}$/.test(value) ? value : "";
const validCounter = (value) => /^[1-9]\d{0,14}$/.test(value);

export function marketingSettings(form) {
  const field = (name) => String(form.get(name) || "").trim();
  const counter = field("counter");
  const yandex = field("yandex");
  const google = field("google");
  const policyUrl = field("policyUrl");
  if ((counter && !validCounter(counter)) || ![yandex, google].every((code) => /^[\w-]{0,160}$/.test(code))) {
    throw new Error("Проверьте номер счётчика и коды подтверждения");
  }
  if (policyUrl) {
    const url = new URL(policyUrl);
    if (url.protocol !== "https:" || url.username || url.password || policyUrl.length > 400) {
      throw new Error("Введите HTTPS-ссылку на политику");
    }
  }
  return { counter, yandex, google, policyUrl };
}

export function readAttribution(raw, counter) {
  if (!counter || typeof raw !== "string" || !raw || raw.length > 1200) return undefined;
  try {
    const input = JSON.parse(raw);
    if (input?.counter !== counter) return undefined;
    const clientId = digits(input.clientId);
    const yclid = digits(input.yclid);
    const campaigns = Object.fromEntries(tags.flatMap((tag) => {
      const value = input[tag];
      return typeof value === "string" && /^[\p{L}\p{N}_. ~:+/-]{1,100}$/u.test(value) ? [[tag, value]] : [];
    }));
    return clientId || yclid || Object.keys(campaigns).length ? { counter, clientId, yclid, campaigns } : undefined;
  } catch {
    return undefined;
  }
}

export function exportDates(now = Date.now()) {
  return { first: formatDate.format(now - 20 * day), last: formatDate.format(now), yesterday: formatDate.format(now - day) };
}

export function conversionFile(store, counter, date, now = Date.now()) {
  const { first, last } = exportDates(now);
  if (!counter || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < first || date > last) return;
  const start = Date.parse(date + "T00:00:00+07:00");
  if (!Number.isFinite(start) || formatDate.format(start) !== date) return;
  const body = ["ClientId,Yclid,Target,DateTime,Price,Currency", ...store.adConversions(counter, start, Math.min(now, start + day))
    .map(({ client_id, yclid, paid_at, amount }) =>
      [digits(client_id), digits(yclid), purchaseGoal, Math.floor(paid_at / 1000), (amount / 100).toFixed(2), "RUB"].join(","))];
  return body.join("\r\n") + "\r\n";
}

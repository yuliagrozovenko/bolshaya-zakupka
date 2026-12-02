import { setTimeout as sleep } from "node:timers/promises";
import { runtime } from "../server/config.mjs";
import { telegramClient } from "../server/telegram.mjs";
import { handleTelegramBatch } from "../server/bot.mjs";
import { syncBotBranding } from "../server/bot-brand.mjs";
import { deliveryWorker } from "../server/delivery.mjs";

const { config, store } = runtime();
let telegram = null;
if (config.telegramToken) {
  try { telegram = telegramClient(config); }
  catch {
    console.error("Проверьте токен и настройки прокси Telegram");
    store.setProxyHealth([{ label: "Ошибка конфигурации", latencyMs: null, failures: 1 }]);
  }
}
const deliverOne = deliveryWorker({ config, store, telegram });
let stopping = false;
const startup = new AbortController();
const stop = () => { stopping = true; startup.abort(); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

async function configureBot() {
  for (let attempt = 1; attempt <= 3 && !stopping; attempt++) {
    try {
      const { failed, menuConfirmed } = await syncBotBranding({ config, store, telegram });
      if (!failed.length) {
        console.info("Оформление Telegram-бота синхронизировано");
        if (!menuConfirmed) console.warn("Telegram пока не подтвердил кнопку меню. Кнопка Mini App доступна по /start.");
        return;
      }
      console.warn("Telegram не применил настройки: " + failed.join(", "));
    } catch {
      console.warn("Не удалось проверить настройки Telegram-бота");
    }
    if (attempt < 3) await sleep(15_000, undefined, { signal: startup.signal }).catch(() => undefined);
  }
}

async function poll() {
  if (!telegram) return;
  while (!stopping) {
    try {
      const updates = await telegram.call("getUpdates", {
        offset: store.cursor(), timeout: 20, limit: 25, allowed_updates: ["message", "callback_query", "pre_checkout_query"],
      }, { timeout: 25_000, retry: true });
      await handleTelegramBatch(updates, { config, store, telegram }, () => !stopping);
    } catch {
      console.error("Временная ошибка опроса Telegram");
      await sleep(2500);
    }
  }
}

async function deliver(channel) {
  while (!stopping) {
    try {
      if (!await deliverOne(channel)) await sleep(1000);
    } catch {
      console.error("Временная ошибка обработки очереди");
      await sleep(2500);
    }
  }
}

const health = telegram ? setInterval(() => {
  telegram.probe().then(() => store.setProxyHealth(telegram.health())).catch(() => undefined);
}, 30_000) : null;
if (telegram) await telegram.probe().then(() => store.setProxyHealth(telegram.health()));
const loops = [poll()];
if (telegram) loops.push(deliver("telegram"), configureBot());
if (config.smtpUrl && config.smtpFrom) loops.push(deliver("email"));
// Keep the VPS worker alive before its delivery channels have been configured.
while (!stopping && !telegram && !(config.smtpUrl && config.smtpFrom)) await sleep(1000);
await Promise.all(loops);
if (health) clearInterval(health);
store.db.close();

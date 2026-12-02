import { setTimeout as sleep } from "node:timers/promises";
import { runtime } from "../server/config.mjs";
import { telegramClient } from "../server/telegram.mjs";
import { handleTelegramUpdate } from "../server/bot.mjs";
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
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

async function poll() {
  if (!telegram) return;
  while (!stopping) {
    try {
      const updates = await telegram.call("getUpdates", {
        offset: store.cursor(), timeout: 20, limit: 25, allowed_updates: ["message", "callback_query", "pre_checkout_query"],
      }, { timeout: 25_000, retry: true });
      for (const update of updates) {
        if (stopping) break;
        await handleTelegramUpdate(update, { config, store, telegram });
        store.setCursor(update.update_id + 1);
      }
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
if (telegram) loops.push(deliver("telegram"));
if (config.smtpUrl && config.smtpFrom) loops.push(deliver("email"));
// Keep the VPS worker alive before its delivery channels have been configured.
while (!stopping && !telegram && !(config.smtpUrl && config.smtpFrom)) await sleep(1000);
await Promise.all(loops);
if (health) clearInterval(health);
store.db.close();

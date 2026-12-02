import { setTimeout as sleep } from "node:timers/promises";
import { runtime } from "../server/config.mjs";
import { telegramClient } from "../server/telegram.mjs";
import { handleTelegramUpdate } from "../server/bot.mjs";
import { deliveryWorker } from "../server/delivery.mjs";

const { config, store } = runtime();
const telegram = config.telegramToken ? telegramClient(config) : null;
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
        await handleTelegramUpdate(update, { config, store, telegram });
        store.setCursor(update.update_id + 1);
      }
    } catch {
      console.error("Временная ошибка опроса Telegram");
      await sleep(2500);
    }
  }
}

async function deliver() {
  while (!stopping) {
    try {
      if (!await deliverOne()) await sleep(1000);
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
await Promise.all([poll(), deliver()]);
if (health) clearInterval(health);
store.db.close();

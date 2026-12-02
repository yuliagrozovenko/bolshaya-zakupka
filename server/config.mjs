import { resolve } from "node:path";
import { createStore } from "./store.mjs";

export function readConfig(env = process.env) {
  return {
    dataDir: resolve(/* turbopackIgnore: true */ env.DATA_DIR || "./data"),
    origin: env.PUBLIC_ORIGIN?.replace(/\/$/, "") || "http://127.0.0.1:3000",
    yooMoneyEnabled: env.YOOMONEY_ENABLED === "1",
    yooMoneyWallet: env.YOOMONEY_WALLET,
    yooMoneySecret: env.YOOMONEY_NOTIFICATION_SECRET,
    yooKassaShopId: env.YOOKASSA_SHOP_ID,
    yooKassaKey: env.YOOKASSA_SECRET_KEY,
    yooKassaMode: env.YOOKASSA_MODE,
    receiptMode: env.RECEIPT_MODE,
    receiptVat: Number(env.RECEIPT_VAT_CODE),
    receiptSubject: env.RECEIPT_SUBJECT,
    telegramToken: env.TELEGRAM_BOT_TOKEN,
    telegramUsername: env.TELEGRAM_BOT_USERNAME?.replace(/^@/, ""),
    telegramTest: env.TELEGRAM_TEST === "1",
    telegramProxies: env.TELEGRAM_PROXIES || "",
    telegramProxyRequired: env.TELEGRAM_PROXY_REQUIRED !== "0",
    smtpUrl: env.SMTP_URL,
    smtpFrom: env.SMTP_FROM,
    adminPassword: env.ADMIN_PASSWORD,
    adminSessionSecret: env.ADMIN_SESSION_SECRET,
  };
}

const config = readConfig();
/** @type {ReturnType<typeof createStore> | undefined} */
let store;
export function runtime() {
  store ??= createStore(config.dataDir);
  return { config, store };
}

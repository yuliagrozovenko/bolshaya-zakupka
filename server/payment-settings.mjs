import { seal, unseal } from "./sealed-settings.mjs";

const purpose = "shop-payment-profile";
export const receiptSubjects = {
  intellectual_activity: "Результат интеллектуальной деятельности",
  commodity: "Товар",
  service: "Услуга",
  another: "Иной предмет расчёта",
};

function environment(config) {
  return {
    yooMoneyEnabled: config.yooMoneyEnabled ?? Boolean(config.yooMoneyWallet),
    yooMoneyWallet: config.yooMoneyWallet || "",
    yooMoneySecret: config.yooMoneySecret || "",
    yooKassaEnabled: Boolean(config.yooKassaShopId && config.yooKassaKey),
    yooKassaShopId: config.yooKassaShopId || "",
    yooKassaKey: config.yooKassaKey || "",
    yooKassaMode: config.yooKassaMode || "",
    receiptMode: config.receiptMode || "",
    receiptVat: config.receiptVat || null,
    receiptSubject: config.receiptSubject || "",
  };
}

function readProfile(config, row) {
  return row ? JSON.parse(unseal(row.payload, config.adminSessionSecret, purpose)) : environment(config);
}

/** @param {string|null} [orderId] */
export function paymentConfig(config, store, orderId = null) {
  const row = store.paymentProfile(orderId);
  return { ...config, ...readProfile(config, row), paymentProfileId: row?.id ?? null };
}

export class PaymentSettingsError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const cleanSecret = (value) => value.length <= 512 && !/\s/.test(value);

function moneyFields(form, current) {
  const enabled = form.get("moneyEnabled") === "1";
  const wallet = String(form.get("wallet") ?? "").trim();
  const secret = String(form.get("moneySecret") ?? "").trim()
    || (wallet === current.yooMoneyWallet ? current.yooMoneySecret : "");
  if ((wallet && !/^\d{10,20}$/.test(wallet)) || !cleanSecret(secret)) throw new PaymentSettingsError("money-invalid");
  if (enabled && (!wallet || !secret)) throw new PaymentSettingsError("money-required");
  return { yooMoneyEnabled: enabled, yooMoneyWallet: wallet, yooMoneySecret: secret };
}

function kassaFields(form, current) {
  const enabled = form.get("kassaEnabled") === "1";
  const shop = String(form.get("shopId") ?? "").trim();
  const mode = form.get("kassaMode");
  const receipt = form.get("receiptMode");
  const vat = Number(form.get("receiptVat"));
  const subject = String(form.get("receiptSubject") ?? "");
  const key = String(form.get("kassaKey") ?? "").trim()
    || (shop === current.yooKassaShopId && mode === current.yooKassaMode ? current.yooKassaKey : "");
  if ((shop && !/^\d{1,20}$/.test(shop)) || !cleanSecret(key) || !["test", "live"].includes(mode)
      || !["", "seller", "yookassa"].includes(receipt) || !Number.isInteger(vat) || vat < 1 || vat > 12
      || !/^[a-z_]{1,40}$/.test(subject)) throw new PaymentSettingsError("kassa-invalid");
  if (enabled && (!shop || !key)) throw new PaymentSettingsError("kassa-required");
  if (enabled && ((mode === "live" && (key.startsWith("test_") || !receipt))
      || (mode === "test" && key.startsWith("live_")))) throw new PaymentSettingsError("kassa-mode");
  return { yooKassaEnabled: enabled, yooKassaShopId: shop, yooKassaKey: key, yooKassaMode: mode,
    receiptMode: receipt, receiptVat: vat, receiptSubject: subject };
}

export function savePaymentSettings(form, provider, config, store) {
  const row = store.paymentProfile();
  if (form.get("revision") !== String(row?.id ?? "")) throw new PaymentSettingsError("payment-conflict");
  const current = readProfile(config, row);
  const edits = provider === "ЮMoney" ? moneyFields(form, current) : kassaFields(form, current);
  const encode = (profile) => seal(JSON.stringify(profile), config.adminSessionSecret, purpose);
  if (!store.savePaymentProfile(encode({ ...current, ...edits }), row ? null : encode(current), row?.id ?? null, provider)) {
    throw new PaymentSettingsError("payment-conflict");
  }
}

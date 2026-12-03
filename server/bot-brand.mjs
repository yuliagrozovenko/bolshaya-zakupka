import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const name = "Большая закупка";
const shortDescription = "Книга домашних заготовок в PDF. Меню, список продуктов и рецепты.";
const description = "Около 20 домашних заготовок на 2–3 недели. В PDF-книге есть меню, список продуктов, рецепты и план подготовки. Откройте книгу в Mini App или нажмите /buy. Уже купили книгу? Ваши покупки доступны по /orders.";
const commands = [
  { command: "start", description: "Открыть книгу" },
  { command: "buy", description: "Купить книгу" },
  { command: "orders", description: "Мои покупки" },
  { command: "terms", description: "Условия покупки" },
  { command: "support", description: "Написать продавцу" },
  { command: "paysupport", description: "Поддержка по оплате" },
  { command: "myid", description: "Показать мой Telegram ID" },
];

export const miniAppUrl = (origin) => origin.startsWith("https://") ? `${origin}/mini` : undefined;
export const welcomeImage = new URL("../public/media/telegram-welcome.jpg", import.meta.url);
const avatarImage = new URL("../public/media/telegram-avatar.jpg", import.meta.url);

function commandListMatches(value) {
  return Array.isArray(value) && value.length === commands.length && value.every((item, index) =>
    item.command === commands[index].command && item.description === commands[index].description);
}

export async function syncBotBranding({ config, store, telegram }) {
  const call = (method, body = {}, attachment) => telegram.call(method, body, {
    retry: !attachment, timeout: attachment ? 12_000 : 6000, attachment,
  });
  const account = await call("getMe");
  if (!account?.is_bot || !account.id || (config.telegramUsername
      && account.username?.toLowerCase() !== config.telegramUsername.toLowerCase())) {
    throw new Error("Telegram вернул другой аккаунт бота");
  }

  const syncText = async (field, getMethod, setMethod, value) => {
    if ((await call(getMethod))?.[field] !== value && await call(setMethod, { [field]: value }) !== true) {
      throw new Error(field);
    }
  };
  const syncCommands = async () => {
    if (!commandListMatches(await call("getMyCommands")) && await call("setMyCommands", { commands }) !== true) {
      throw new Error("команды");
    }
  };
  const syncAvatar = async () => {
    const bytes = await readFile(avatarImage);
    const revision = `${account.id}:${createHash("sha256").update(bytes).digest("hex")}`;
    if (store.settings().telegramAvatar === revision) return;
    const updated = await call("setMyProfilePhoto", { photo: { type: "static", photo: "attach://avatar" } },
      { field: "avatar", filename: "telegram-avatar.jpg", type: "image/jpeg", bytes });
    if (updated !== true) throw new Error("аватар");
    store.setTelegramAvatar(revision);
  };
  let menuConfirmed = true;
  const syncMenu = async () => {
    const url = miniAppUrl(config.origin);
    if (!url) return;
    const text = "Открыть книгу";
    const matches = (menu) => menu?.type === "web_app" && menu.text === text && menu.web_app?.url === url;
    if (matches(await call("getChatMenuButton"))) return;
    const updated = await call("setChatMenuButton", { menu_button: { type: "web_app", text, web_app: { url } } });
    if (updated !== true) throw new Error("меню");
    menuConfirmed = matches(await call("getChatMenuButton"));
  };
  const tasks = [
    ["имя", syncText("name", "getMyName", "setMyName", name)],
    ["короткое описание", syncText("short_description", "getMyShortDescription", "setMyShortDescription", shortDescription)],
    ["описание", syncText("description", "getMyDescription", "setMyDescription", description)],
    ["команды", syncCommands()],
    ["аватар", syncAvatar()],
    ["меню", syncMenu()],
  ];
  const results = await Promise.allSettled(tasks.map(([, task]) => task));
  const failed = tasks.filter((_, index) => results[index].status === "rejected").map(([label]) => label);
  return { failed, menuConfirmed };
}

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { connect } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [, , command, directory] = process.argv;
const host = "api.telegram.org";
const botPrefix = "/bot123:Test_Token/";
const port = Number(process.env.GATEWAY_PORT || 8080);
const certFile = join(directory, "telegram.pem");
const keyFile = join(directory, "telegram-key.pem");

if (command === "certificates") {
  const { default: selfsigned } = await import("selfsigned");
  const { private: key, cert } = await selfsigned.generate([{ name: "commonName", value: host }]);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(certFile, cert, { mode: 0o644 });
  await writeFile(keyFile, key, { mode: 0o600 });
} else if (command === "serve") {
  await serve();
} else {
  throw new Error("Usage: telegram-gateway.mjs certificates|serve <directory>");
}

async function serve() {
  const updates = [];
  const calls = [];
  const profile = { name: "", description: "", short_description: "", commands: [], menu_button: { type: "commands" } };
  const profileFields = {
    getMyName: "name", setMyName: "name",
    getMyDescription: "description", setMyDescription: "description",
    getMyShortDescription: "short_description", setMyShortDescription: "short_description",
    getMyCommands: "commands", setMyCommands: "commands",
    getChatMenuButton: "menu_button", setChatMenuButton: "menu_button",
  };
  let messageId = 1;
  const json = (res, body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const bytes = async (req) => {
    const data = [];
    for await (const chunk of req) data.push(chunk);
    return Buffer.concat(data);
  };
  const tls = createTlsServer({ cert: await readFile(certFile), key: await readFile(keyFile) }, async (req, res) => {
    try {
      if (req.method !== "POST" || !req.url?.startsWith(botPrefix)) return json(res, { ok: false }, 401);
      const method = req.url.slice(botPrefix.length);
      const body = await bytes(req);
      let params;
      if (["sendDocument", "sendPhoto", "setMyProfilePhoto"].includes(method)) {
        const form = await new Response(body, { headers: { "Content-Type": req.headers["content-type"] } }).formData();
        const field = { sendDocument: "document", sendPhoto: "photo", setMyProfilePhoto: "avatar" }[method];
        const file = form.get(field);
        const content = Buffer.from(await file.arrayBuffer());
        params = { chat_id: form.get("chat_id"), sha256: createHash("sha256").update(content).digest("hex") };
        if (method === "sendPhoto") {
          params.caption = form.get("caption");
          params.reply_markup = JSON.parse(form.get("reply_markup"));
        } else if (method === "setMyProfilePhoto") {
          params.photo = JSON.parse(form.get("photo"));
          params.contentType = file.type;
        }
      } else {
        params = JSON.parse(body);
      }

      const field = profileFields[method];
      if (field) {
        if (method.startsWith("set")) {
          profile[field] = params[field];
          calls.push({ method, params });
          return json(res, { ok: true, result: true });
        }
        const result = field === "commands" || field === "menu_button" ? profile[field] : { [field]: profile[field] };
        return json(res, { ok: true, result });
      }

      switch (method) {
        case "getMe":
          return json(res, { ok: true, result: { id: 123, is_bot: true, username: "DemoZakupkaBot" } });
        case "getUpdates": {
          const batch = updates.filter((item) => item.update_id >= params.offset).slice(0, params.limit || 25);
          if (!batch.length) await sleep(120);
          return json(res, { ok: true, result: batch });
        }
        case "createInvoiceLink":
          calls.push({ method, params });
          return json(res, { ok: true, result: `https://t.me/$fixture-${params.payload}` });
        case "sendMessage":
        case "sendPhoto":
        case "sendInvoice":
        case "sendDocument":
          calls.push({ method, params });
          return json(res, { ok: true, result: { message_id: messageId++ } });
        case "answerPreCheckoutQuery":
        case "answerCallbackQuery":
        case "setMyProfilePhoto":
          calls.push({ method, params });
          return json(res, { ok: true, result: true });
        default:
          return json(res, { ok: false }, 404);
      }
    } catch {
      json(res, { ok: false }, 400);
    }
  });
  await new Promise((resolve) => tls.listen(0, "127.0.0.1", resolve));
  const proxy = createServer(async (req, res) => {
    if (req.url === "/fixture/calls" && req.method === "GET") return json(res, calls);
    if (req.url === "/fixture/updates" && req.method === "POST") {
      const batch = JSON.parse(await bytes(req));
      updates.push(...batch);
      updates.sort((left, right) => left.update_id - right.update_id);
      return json(res, { ok: true });
    }
    return json(res, { ok: false }, 404);
  });
  proxy.on("connect", (req, downstream, initial) => {
    if (req.url !== `${host}:443`) {
      downstream.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    const upstream = connect(tls.address().port, "127.0.0.1");
    upstream.once("connect", () => {
      downstream.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (initial.length) upstream.write(initial);
      downstream.pipe(upstream).pipe(downstream);
    });
    upstream.on("error", () => downstream.destroy());
    downstream.on("error", () => upstream.destroy());
    downstream.on("close", () => upstream.destroy());
  });
  proxy.listen(port, "0.0.0.0");
}

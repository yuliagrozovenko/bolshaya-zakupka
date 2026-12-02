import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as httpServer } from "node:http";
import { createServer as httpsServer } from "node:https";
import { connect, createServer as netServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import selfsigned from "selfsigned";
import { deliveryWorker } from "../server/delivery.mjs";
import { downloadResponse, uploadPdf } from "../server/files.mjs";
import { createStore } from "../server/store.mjs";
import { telegramClient, telegramHttps } from "../server/telegram.mjs";

async function listen(t, server) {
  const sockets = new Set();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => {
    for (const socket of sockets) socket.destroy();
    server.close(resolve);
  }));
  return server.address().port;
}

function proxyTo(port, expectedAuth, connections, { delay, unavailable }) {
  const proxy = httpServer();
  proxy.on("connect", async (req, downstream, head) => {
    // The test proxy only forwards Telegram's expected target to our local fixture.
    if (req.url !== "api.telegram.org:443" || req.headers["proxy-authorization"] !== expectedAuth) {
      downstream.end("HTTP/1.1 407 Proxy Authentication Required\r\nConnection: close\r\n\r\n");
      return;
    }
    connections.push(req.url);
    if (unavailable()) {
      downstream.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      return;
    }
    if (delay) await sleep(delay);
    const upstream = connect(port, "127.0.0.1");
    upstream.once("connect", () => {
      downstream.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      downstream.pipe(upstream).pipe(downstream);
    });
    upstream.on("error", () => downstream.destroy());
    downstream.on("error", () => upstream.destroy());
    downstream.on("close", () => upstream.destroy());
  });
  return proxy;
}

test("Telegram uses authenticated CONNECT and switches routes before an outgoing PDF reaches Telegram", { timeout: 15_000 }, async (t) => {
  const { private: key, cert } = await selfsigned.generate([{ name: "commonName", value: "api.telegram.org" }]);
  const received = [];
  const telegramPort = await listen(t, httpsServer({ key, cert }, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    received.push({ url: req.url, body, type: req.headers["content-type"] });
    if (req.url.endsWith("/sendMessage")) {
      req.socket.destroy();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true, result: { message_id: 17 } }));
  }));

  const expectedAuth = "Basic " + Buffer.from("proxy:fixture").toString("base64");
  const first = [];
  const second = [];
  let firstDown = false;
  const firstPort = await listen(t, proxyTo(telegramPort, expectedAuth, first, { unavailable: () => firstDown }));
  const secondPort = await listen(t, proxyTo(telegramPort, expectedAuth, second, { delay: 160, unavailable: () => false }));
  const client = telegramClient({
    telegramToken: "123:Test_Token", telegramProxyRequired: true,
    telegramProxies: `http://proxy:fixture@127.0.0.1:${firstPort},http://proxy:fixture@127.0.0.1:${secondPort}`,
  }, (options) => telegramHttps({ ...options, ca: cert }));

  await client.probe();
  assert(client.health()[0].latencyMs < client.health()[1].latencyMs);
  assert.deepEqual([first.length, second.length], [1, 1]);
  firstDown = true;
  const result = await client.call("sendDocument", { chat_id: "811", caption: "Книга" }, { attachment: Buffer.from("%PDF-test") });
  assert.equal(result.message_id, 17);
  assert.deepEqual([first.length, second.length], [2, 2]);
  const sends = received.filter(({ url }) => url.endsWith("/sendDocument"));
  assert.equal(sends.length, 1);
  assert.match(sends[0].type, /^multipart\/form-data; boundary=/);
  assert.match(sends[0].body, /name="chat_id"\r\n\r\n811/);
  assert.match(sends[0].body, /%PDF-test/);

  firstDown = false;
  await client.probe();
  const otherConnections = second.length;
  await assert.rejects(client.call("sendMessage", { chat_id: "811", text: "Разрешённый тест" }), /недоступен/);
  assert.equal(received.filter(({ url }) => url.endsWith("/sendMessage")).length, 1);
  assert.equal(second.length, otherConnections);
});

function smtpFixture(attempts, messages) {
  return netServer((socket) => {
    let buffer = "";
    let recipient;
    let data = null;
    socket.setEncoding("utf8");
    socket.on("error", () => undefined);
    socket.write("220 localhost ESMTP fixture\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== null) {
          if (line === ".") {
            messages.push({ recipient, message: data.join("\r\n") });
            data = null;
            socket.write("250 2.0.0 accepted\r\n");
          } else data.push(line.startsWith("..") ? line.slice(1) : line);
        } else if (line.startsWith("EHLO")) socket.write("250-localhost\r\n250 SIZE 30000000\r\n");
        else if (line.startsWith("MAIL FROM:")) socket.write("250 2.1.0 sender ok\r\n");
        else if (line.startsWith("RCPT TO:")) {
          recipient = /^RCPT TO:<([^>]+)>/.exec(line)?.[1];
          attempts.push(recipient);
          socket.write(attempts.length === 1 ? "451 4.3.0 try again\r\n" : "250 2.1.5 recipient ok\r\n");
        } else if (line === "DATA") {
          data = [];
          socket.write("354 transmit data\r\n");
        } else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("500 unknown command\r\n");
      }
    });
  });
}

test("order delivery retries a temporary SMTP rejection and sends the pinned PDF to the order email", { timeout: 10_000 }, async (t) => {
  const attempts = [];
  const messages = [];
  const port = await listen(t, smtpFixture(attempts, messages));
  const directory = await mkdtemp(join(tmpdir(), "zakupka-smtp-test-"));
  const store = createStore(directory);
  t.after(async () => { store.db.close(); await rm(directory, { recursive: true, force: true }); });
  const original = Buffer.from("%PDF-1.7\noriginal PDF for the purchaser\n%%EOF");
  const buyer = "buyer@example.test";
  await uploadPdf(store, "cookbook.pdf", original);
  store.updateSettings({ emailMode: "file", telegramMode: "link" });
  const { order } = store.createOrder({ provider: "yoomoney", email: buyer, telegramId: "811" });
  await uploadPdf(store, "new-cookbook.pdf", Buffer.from("%PDF-1.7\nreplacement PDF\n%%EOF"));
  const payment = { provider: "yoomoney", orderId: order.id, externalId: "smtp-order", amount: order.amount, currency: order.currency };
  assert.equal(store.receivePayment(payment), "paid");
  assert.equal(store.receivePayment(payment), "duplicate");
  const telegramCalls = [];
  const deliverOne = deliveryWorker({
    store,
    config: { origin: "https://shop.example.test", smtpUrl: `smtp://127.0.0.1:${port}`, smtpFrom: "orders@example.test" },
    telegram: { call: async (method, body) => { telegramCalls.push({ method, body }); return { message_id: 5 }; } },
  });
  assert(await deliverOne("email"));
  const emailJob = store.snapshot().deliveries.find((row) => row.channel === "email");
  assert.equal(emailJob.state, "queued");
  assert.equal(messages.length, 0);
  assert(await deliverOne("telegram"));
  assert.equal(telegramCalls[0].method, "sendMessage");
  assert.equal(telegramCalls[0].body.chat_id, "811");
  const token = new URL(telegramCalls[0].body.text.split("\n")[1]).searchParams.get("order");
  assert.deepEqual(Buffer.from(await downloadResponse(store, token).arrayBuffer()), original);

  store.db.prepare("UPDATE outbox SET available_at = 0 WHERE id = ?").run(emailJob.id);
  assert(await deliverOne("email"));
  assert.equal(await deliverOne("email"), false);
  assert.deepEqual(attempts, [buyer, buyer]);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].recipient, buyer);
  assert.match(messages[0].message, /filename=cookbook\.pdf/);
  assert(messages[0].message.includes(original.toString("base64")));
  const delivered = store.snapshot().deliveries.find((row) => row.channel === "email");
  assert.equal(delivered.state, "sent");
  assert.equal(delivered.attempts, 2);
});

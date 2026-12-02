import { createHash, randomUUID } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { privateHeaders } from "./security.mjs";
import { orderIdValid } from "./store.mjs";

export const maxPdfBytes = 20 * 1024 * 1024;
const header = Buffer.from("%PDF-");

export function pdfPath(directory, id) {
  if (!orderIdValid(id)) throw new Error("Неизвестный файл");
  return resolve(directory, "books", `${id}.pdf`);
}

export async function uploadPdf(store, name, input) {
  if (!input || input.length > maxPdfBytes || !input.subarray(0, header.length).equals(header)) {
    throw new Error("Выберите PDF размером до 20 МБ");
  }
  const file = {
    id: randomUUID(),
    name: (typeof name === "string" ? name : "").split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f\x7f]/g, "")
      .slice(0, 150).replace(/(?:\.pdf)?$/i, ".pdf") || "Большая закупка.pdf",
    size: input.length,
    digest: createHash("sha256").update(input).digest("hex"),
  };
  await mkdir(resolve(store.directory, "books"), { recursive: true, mode: 0o700 });
  const path = pdfPath(store.directory, file.id);
  await writeFile(path, input, { flag: "wx", mode: 0o600, flush: true });
  try {
    return store.addFile(file);
  } catch (error) {
    await unlink(path).catch(() => undefined);
    throw error;
  }
}

export function downloadResponse(store, token) {
  const order = store.byToken(token, "buyer") ?? store.byToken(token, "download");
  if (order?.status !== "paid") return new Response("Доступ к скачиванию закрыт", { status: 403, headers: privateHeaders });
  const file = store.file(order.file_id);
  if (!file) return new Response("Файл временно недоступен", { status: 503, headers: privateHeaders });
  if (order.test) {
    return new Response("Тестовая оплата подтверждена.", { headers: {
      ...privateHeaders, "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": "attachment; filename=test.txt",
    } });
  }
  const path = pdfPath(store.directory, file.id);
  const info = statSync(path, { throwIfNoEntry: false });
  if (!info?.isFile() || info.size !== file.size) return new Response("Файл временно недоступен", { status: 503, headers: privateHeaders });
  return new Response(Readable.toWeb(createReadStream(path)), { headers: {
    ...privateHeaders,
    "Content-Type": "application/pdf",
    "Content-Length": String(file.size),
    "Content-Disposition": `attachment; filename="bolshaya-zakupka.pdf"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g, "%27")}`,
  } });
}

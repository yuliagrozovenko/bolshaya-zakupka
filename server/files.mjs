import { createHash, randomUUID } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { privateHeaders } from "./security.mjs";
import { orderIdValid } from "./store.mjs";

export const maxPdfBytes = 20 * 1024 * 1024;
const downloadBlockSize = 16 * 1024;
const header = Buffer.from("%PDF-");
const testFile = Buffer.from("Тестовая оплата подтверждена.");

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

function downloadableFile(store, order) {
  if (order?.status !== "paid") return new Response("Доступ к скачиванию закрыт", { status: 403, headers: privateHeaders });
  const file = store.file(order.file_id);
  if (!file) return new Response("Файл временно недоступен", { status: 503, headers: privateHeaders });
  if (order.test) return {
    name: "test.txt", size: testFile.length, digest: createHash("sha256").update(testFile).digest("hex"),
    type: "text/plain; charset=utf-8", bytes: testFile,
  };
  const path = pdfPath(store.directory, file.id);
  const info = statSync(path, { throwIfNoEntry: false });
  if (!info?.isFile() || info.size !== file.size) return new Response("Файл временно недоступен", { status: 503, headers: privateHeaders });
  return { ...file, path, type: "application/pdf" };
}

const fileContent = (file, start, end) => file.bytes
  ? file.bytes.subarray(start, end + 1)
  : Readable.toWeb(createReadStream(file.path, { start, end }));

export function downloadResponse(store, token) {
  const file = downloadableFile(store, store.byToken(token, "buyer") ?? store.byToken(token, "download"));
  if (file instanceof Response) return file;
  const disposition = file.bytes ? "attachment; filename=test.txt"
    : `attachment; filename="bolshaya-zakupka.pdf"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g, "%27")}`;
  return new Response(fileContent(file, 0, file.size - 1), { headers: {
    ...privateHeaders,
    "Content-Type": file.type,
    "Content-Length": String(file.size),
    "Content-Disposition": disposition,
  } });
}

export function downloadManifest(store, order) {
  const file = downloadableFile(store, order);
  if (file instanceof Response) return file;
  return Response.json({
    name: file.name, size: file.size, sha256: file.digest, type: file.type, blockSize: downloadBlockSize,
    ticket: store.grant(order.id, "transfer", 30 * 60_000),
  }, { headers: privateHeaders });
}

export function downloadBlock(store, ticket, offset, length) {
  const file = downloadableFile(store, store.byToken(ticket, "transfer"));
  if (file instanceof Response) return file;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1
      || length > downloadBlockSize || offset + length > file.size) {
    return new Response("Некорректный диапазон", { status: 416, headers: privateHeaders });
  }
  return new Response(fileContent(file, offset, offset + length - 1), { headers: {
    ...privateHeaders,
    "Content-Type": "application/octet-stream",
    "Content-Length": String(length),
  } });
}

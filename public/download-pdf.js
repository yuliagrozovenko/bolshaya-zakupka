const status = document.getElementById("download-status");
const progress = document.getElementById("download-progress");
const retry = document.getElementById("download-retry");
const save = document.getElementById("download-save");
const direct = document.getElementById("download-direct");
const endpoint = new URL(direct.href);

function requireResponse(response) {
  if (response.status === 403) throw new DOMException("Доступ к скачиванию закрыт.", "NotAllowedError");
  if (!response.ok) throw new Error("Сервер не смог выдать файл.");
  return response;
}

async function fetchWithTimeout(url, consume) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    return await consume(requireResponse(response));
  } finally { clearTimeout(timer); }
}

async function receiveDirect(file, report) {
  const controller = new AbortController();
  let timer;
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), 4200);
  };
  reset();
  try {
    const response = requireResponse(await fetch(endpoint, { signal: controller.signal, cache: "no-store" }));
    if (!response.body) throw new Error("Загрузка прервалась.");
    const reader = response.body.getReader();
    const bytes = new Uint8Array(file.size);
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (received + value.length > bytes.length) throw new Error("Размер файла не совпал.");
      bytes.set(value, received);
      received += value.length;
      report(received);
      reset();
    }
    if (received !== bytes.length) throw new Error("Загрузка прервалась.");
    return bytes;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function receiveBlocks(file, report) {
  const bytes = new Uint8Array(file.size);
  let next = 0;
  let received = 0;
  let failed = false;
  const read = async (offset, length) => {
    const url = new URL(endpoint);
    url.search = new URLSearchParams({ ticket: file.ticket, offset: String(offset), length: String(length) });
    const block = await fetchWithTimeout(url, (response) => response.arrayBuffer());
    if (block.byteLength !== length) throw new Error("Получен неполный блок файла.");
    bytes.set(new Uint8Array(block), offset);
    received += length;
    report(received);
  };
  const recover = async (offset, length) => {
    try { await read(offset, length); }
    catch (error) {
      if (error.name === "NotAllowedError") throw error;
      if (length <= file.blockSize / 2) {
        await read(offset, length);
      } else {
        const half = Math.floor(length / 2);
        await read(offset, half);
        await read(offset + half, length - half);
      }
    }
  };
  const worker = async () => {
    try {
      while (!failed && next < bytes.length) {
        const offset = next;
        const length = Math.min(file.blockSize, bytes.length - offset);
        next += length;
        await recover(offset, length);
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  };
  const workers = Math.min(12, Math.ceil(bytes.length / file.blockSize));
  const results = await Promise.allSettled(Array.from({ length: workers }, worker));
  const error = results.find((result) => result.status === "rejected");
  if (error) throw error.reason;
  return bytes;
}

async function fileMatches(bytes, expected) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return sha256 === expected;
}

async function prepare() {
  retry.hidden = true;
  direct.hidden = true;
  progress.value = 0;
  progress.hidden = false;
  status.textContent = "Скачиваем файл.";
  try {
    const manifest = new URL(endpoint);
    manifest.searchParams.set("manifest", "1");
    const file = await fetchWithTimeout(manifest, (response) => response.json());
    const report = (received) => { progress.value = 100 * received / file.size; };
    let bytes;
    try {
      bytes = await receiveDirect(file, report);
      if (!await fileMatches(bytes, file.sha256)) throw new Error("Контрольная сумма файла не совпала.");
    } catch (error) {
      if (error.name === "NotAllowedError") throw error;
      status.textContent = "Восстанавливаем загрузку.";
      progress.value = 0;
      bytes = await receiveBlocks(file, report);
      if (!await fileMatches(bytes, file.sha256)) throw new Error("Контрольная сумма файла не совпала.");
    }
    save.href = URL.createObjectURL(new Blob([bytes], { type: file.type }));
    save.download = file.name;
    save.hidden = false;
    status.textContent = "Файл готов. Если скачивание не началось, нажмите «Сохранить файл».";
    save.click();
  } catch (error) {
    status.textContent = error.name === "NotAllowedError" ? error.message : "Не удалось загрузить файл целиком. Попробуйте ещё раз.";
    retry.hidden = false;
    direct.hidden = false;
    progress.hidden = true;
  }
}

retry.addEventListener("click", prepare);
void prepare();

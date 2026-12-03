import { adminUrl, tabForSection } from "./admin-routes.js";

function openLegacyLink() {
  const fragment = location.hash.slice(1);
  const tab = tabForSection(fragment);
  if (!tab) return;
  const url = new URL(location.href);
  const current = document.querySelector("[data-admin-tab]")?.dataset.adminTab ?? url.searchParams.get("tab");
  const newPath = adminUrl(tab, url.searchParams);
  if (tab !== current || !url.searchParams.has("tab")) {
    const anchor = fragment === tab ? "" : location.hash;
    location.replace(newPath + anchor);
    return;
  }
  const record = document.getElementById(fragment);
  if (record instanceof HTMLDetailsElement && !record.open) {
    record.open = true;
    record.scrollIntoView();
  }
}

const menu = document.querySelector(".admin-menu");
menu?.addEventListener("click", (event) => {
  if (event.target.closest(".admin-nav a")) menu.open = false;
});
document.addEventListener("invalid", (event) => {
  const disclosure = event.target.closest("details");
  if (disclosure) disclosure.open = true;
}, true);
const receiptMode = document.querySelector('select[name="receiptMode"]');
receiptMode?.addEventListener("change", () => {
  document.getElementById("kassa-receipt").open = receiptMode.value === "yookassa";
});
window.addEventListener("hashchange", openLegacyLink);
openLegacyLink();
const thread = document.querySelector(".admin-thread[data-latest]");
if (thread) thread.scrollTop = thread.scrollHeight;
document.querySelector(".admin-feedback[tabindex]")?.focus({ preventScroll: true });

for (const address of document.querySelectorAll("[data-copy-address]")) {
  const field = address.querySelector("input");
  const button = address.querySelector("button");
  const status = address.querySelector("[role=status]");
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      status.textContent = "Адрес скопирован";
    } catch {
      field.focus();
      field.select();
      status.textContent = "Скопируйте выделенный адрес";
    }
  });
}

function refreshInbox(current, html) {
  const next = new DOMParser().parseFromString(html, "text/html").querySelector("[data-support-inbox]");
  if (!next) return;
  if (current.dataset.chat !== next.dataset.chat) {
    if (!current.dataset.chat) {
      current.replaceWith(next);
      const thread = next.querySelector(".admin-thread[data-latest]");
      if (thread) thread.scrollTop = thread.scrollHeight;
    }
    return;
  }
  for (const [region, scrollArea] of [[".admin-inbox-list", "ul"], ["[data-thread-view]", ".admin-thread"]]) {
    const old = current.querySelector(region);
    const updated = next.querySelector(region);
    if (!old || !updated || old.contains(document.activeElement) || old.innerHTML === updated.innerHTML) continue;
    const scroller = old.querySelector(scrollArea);
    const atBottom = scroller?.matches("[data-latest]") && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 16;
    old.replaceWith(updated);
    const replacement = updated.querySelector(scrollArea);
    if (replacement) replacement.scrollTop = atBottom ? replacement.scrollHeight : scroller?.scrollTop ?? 0;
  }
}

const dashboard = document.querySelector("[data-admin-tab]");
if (dashboard) {
  let pending = false;
  async function checkUpdates() {
    if (document.hidden || pending) return;
    pending = true;
    const inbox = dashboard.querySelector("[data-support-inbox]");
    const params = new URLSearchParams(location.search);
    params.set("updates", "1");
    if (inbox?.dataset.chat) params.set("chat", inbox.dataset.chat);
    try {
      const response = await fetch(adminUrl(dashboard.dataset.adminTab, params), { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!response.ok) return;
      const updates = await response.json();
      for (const badge of dashboard.querySelectorAll("[data-support-unread]")) {
        badge.textContent = String(updates.unread);
        badge.hidden = updates.unread === 0;
        badge.setAttribute("aria-label", `Новых сообщений ${updates.unread}`);
      }
      if (inbox && updates.inbox) refreshInbox(inbox, updates.inbox);
    } catch {
      // An interrupted refresh leaves the open draft and messages intact.
    } finally {
      pending = false;
    }
  }
  setInterval(checkUpdates, 5000);
  document.addEventListener("visibilitychange", checkUpdates);
}

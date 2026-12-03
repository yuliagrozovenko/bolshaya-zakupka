import { adminUrl, tabForSection } from "./admin-routes.js";
import { adminSelects } from "./admin-select.js";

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

document.addEventListener("invalid", (event) => {
  const disclosure = event.target.closest("details");
  if (disclosure) disclosure.open = true;
}, true);
document.addEventListener("change", (event) => {
  if (event.target.matches('select[name="receiptMode"]')) {
    document.getElementById("kassa-receipt").open = event.target.value === "yookassa";
  }
});
window.addEventListener("hashchange", openLegacyLink);
openLegacyLink();

function preparePage(content, dropdowns) {
  dropdowns.enhance(content);
  const thread = content.querySelector(".admin-thread[data-latest]");
  if (thread) thread.scrollTop = thread.scrollHeight;
  for (const address of content.querySelectorAll("[data-copy-address]")) {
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
  const content = dashboard.querySelector(".admin-content");
  const menu = dashboard.querySelector(".admin-menu");
  const dropdowns = adminSelects(dashboard);
  const nav = [...dashboard.querySelectorAll(".admin-nav a")];
  const badges = [...dashboard.querySelectorAll("[data-support-unread]")];
  let shown = location.href;
  let navigation;
  let scrollTimer;
  preparePage(content, dropdowns);
  content.querySelector(".admin-feedback[tabindex]")?.focus({ preventScroll: true });

  function rememberScroll() {
    if (location.href === shown) history.replaceState({ adminScroll: content.scrollTop }, "");
  }

  function updateBadges(unread) {
    for (const badge of badges) {
      badge.textContent = String(unread);
      badge.hidden = unread === 0;
      badge.setAttribute("aria-label", `Новых сообщений ${unread}`);
    }
  }

  async function visit(url, push, scrollTop = 0) {
    navigation?.abort();
    const controller = new AbortController();
    navigation = controller;
    dropdowns.close();
    menu.open = false;
    content.setAttribute("aria-busy", "true");
    try {
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw Error("Navigation failed");
      const documentNext = new DOMParser().parseFromString(await response.text(), "text/html");
      const next = documentNext.querySelector("[data-admin-tab]");
      if (!next) throw Error("No admin page");
      if (navigation !== controller) return;
      if (push) {
        rememberScroll();
        history.pushState({ adminScroll: 0 }, "", url);
      }
      shown = location.href;
      dashboard.dataset.adminTab = next.dataset.adminTab;
      const links = new Map([...next.querySelectorAll(".admin-nav a[href][aria-current]")]
        .map((link) => [link.getAttribute("href"), link.getAttribute("aria-current")]));
      for (const link of nav) {
        const selected = links.get(link.getAttribute("href"));
        if (selected) link.setAttribute("aria-current", selected);
        else link.removeAttribute("aria-current");
      }
      updateBadges(Number(next.querySelector("[data-support-unread]").textContent));
      content.replaceChildren(...next.querySelector(".admin-content").childNodes);
      preparePage(content, dropdowns);
      (content.querySelector(".admin-feedback[tabindex]") || content).focus({ preventScroll: true });
      content.scrollTop = scrollTop;
      if (url.hash) {
        const target = document.getElementById(url.hash.slice(1));
        if (target instanceof HTMLDetailsElement) target.open = true;
        target?.scrollIntoView({ block: "nearest" });
      }
    } catch {
      if (!controller.signal.aborted) {
        if (push) location.assign(url);
        else location.reload();
      }
    } finally {
      if (navigation === controller) {
        navigation = undefined;
        content.removeAttribute("aria-busy");
      }
    }
  }

  dashboard.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest("a[href]");
    if (!link || link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.pathname !== "/admin" || (url.hash && url.search === location.search)) return;
    event.preventDefault();
    if (url.href === shown && !navigation) {
      menu.open = false;
      return;
    }
    visit(url, true);
  });
  window.addEventListener("popstate", (event) => {
    if (location.href === shown) return;
    const url = new URL(location.href);
    if (url.search === new URL(shown).search && !navigation) {
      shown = location.href;
      return;
    }
    visit(url, false, event.state?.adminScroll ?? 0);
  });
  content.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(rememberScroll, 160);
  });

  let pending = false;
  async function checkUpdates() {
    if (document.hidden || pending || navigation) return;
    pending = true;
    const page = shown;
    const inbox = dashboard.querySelector("[data-support-inbox]");
    const params = new URLSearchParams(location.search);
    params.set("updates", "1");
    if (inbox?.dataset.chat) params.set("chat", inbox.dataset.chat);
    try {
      const response = await fetch(adminUrl(dashboard.dataset.adminTab, params), { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!response.ok) return;
      const updates = await response.json();
      if (page !== shown || navigation) return;
      updateBadges(updates.unread);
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

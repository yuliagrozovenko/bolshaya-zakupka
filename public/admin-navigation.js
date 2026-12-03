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

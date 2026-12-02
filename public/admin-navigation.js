(() => {
  const menu = document.querySelector(".admin-menu");
  const links = document.querySelectorAll(".admin-nav a");
  function showLocation() {
    let active = location.hash || "#orders";
    if (active.startsWith("#order-")) active = "#orders";
    if (active === "#reply") active = "#messages";
    if (["#yoomoney", "#yookassa", "#stars"].includes(active)) active = "#billing";
    for (const link of links) {
      if (link.hash === active) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }
  menu?.addEventListener("click", (event) => {
    if (event.target.closest(".admin-nav a")) menu.open = false;
  });
  window.addEventListener("hashchange", showLocation);
  showLocation();
  const thread = document.querySelector(".admin-thread[data-latest]");
  if (thread) thread.scrollTop = thread.scrollHeight;
  document.querySelector(".admin-feedback[tabindex]")?.focus({ preventScroll: true });
})();

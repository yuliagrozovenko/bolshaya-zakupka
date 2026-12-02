(() => {
  const prompt = document.querySelector("[data-metrika]");
  const settings = document.querySelector("[data-analytics-settings]");
  const attributionField = document.querySelector('input[name="advertising"]');
  if (!prompt || !settings) return;

  const counter = prompt.dataset.metrika;
  const id = Number(counter);
  const choiceKey = "zakupka-analytics";
  const campaignKey = "zakupka-campaign";
  const names = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "yclid"];
  const tagged = Object.fromEntries([...new URLSearchParams(location.search)].filter(([name, value]) =>
    names.includes(name) && (name === "yclid" ? /^\d{1,30}$/.test(value) : /^[\p{L}\p{N}_. ~:+/-]{1,100}$/u.test(value))));
  let started = false;
  let permitted = localChoice() === "allow";

  function localChoice(value) {
    try {
      if (value) localStorage.setItem(choiceKey, value);
      return localStorage.getItem(choiceKey);
    } catch { return null; }
  }

  function savedCampaign() {
    if (Object.keys(tagged).length) return { ...tagged, counter };
    try {
      const saved = JSON.parse(sessionStorage.getItem(campaignKey));
      if (saved?.counter === counter) return saved;
    } catch {}
    return { counter };
  }

  function capture(campaign) {
    if (!permitted) return;
    const data = JSON.stringify(campaign);
    if (attributionField) attributionField.value = data;
    try { sessionStorage.setItem(campaignKey, data); } catch {}
  }

  function start() {
    if (started) return;
    started = true;
    const campaign = savedCampaign();
    capture(campaign);

    window.ym ||= function (...args) { (window.ym.a ||= []).push(args); };
    window.ym.l = Date.now();
    const script = document.createElement("script");
    script.src = "https://mc.yandex.ru/metrika/tag.js";
    script.async = true;
    document.head.append(script);
    const page = new URL(location.pathname, location.origin);
    for (const [name, value] of Object.entries(tagged)) page.searchParams.set(name, value);
    const referer = document.referrer ? new URL(document.referrer).origin : "";
    window.ym(id, "init", { defer: true, clickmap: false, trackLinks: false, webvisor: false,
      accurateTrackBounce: false, disableYtm: true });
    window.ym(id, "hit", page.href, { referer });
    window.ym(id, "getClientID", (value) => {
      if (typeof value === "string" && /^\d{1,30}$/.test(value)) capture({ ...campaign, clientId: value });
    });
  }

  attributionField?.form?.addEventListener("submit", () => {
    if (permitted && started) window.ym(id, "reachGoal", "checkout_start");
  });
  settings.hidden = false;
  settings.addEventListener("click", () => {
    prompt.hidden = false;
    prompt.querySelector("button")?.focus();
  });
  for (const button of prompt.querySelectorAll("[data-analytics-consent]")) {
    button.addEventListener("click", () => {
      const choice = button.dataset.analyticsConsent;
      localChoice(choice);
      prompt.hidden = true;
      permitted = choice === "allow";
      if (permitted) start();
      else {
        if (attributionField) attributionField.value = "";
        try { sessionStorage.removeItem(campaignKey); } catch {}
        if (started) location.reload();
      }
    });
  }
  if (permitted) start();
  else if (localChoice() !== "deny") prompt.hidden = false;
})();

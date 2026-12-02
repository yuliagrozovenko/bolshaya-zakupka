import { privateHeaders } from "./security.mjs";

export const esc = (input) => String(input ?? "").replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function html(markup, status = 200, headers = {}) {
  return new Response(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Большая закупка</title>
<meta name="robots" content="noindex,nofollow">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" type="image/x-icon">
<link rel="stylesheet" href="/fonts/fonts.css"><link rel="stylesheet" href="/site-tokens.css">
<link rel="stylesheet" href="/commerce.css"></head><body>${markup}</body></html>`, {
    status, headers: { ...privateHeaders, "Content-Type": "text/html; charset=utf-8", ...headers },
  });
}

export function notice(title, description, href = "/") {
  return html(`<main class="panel"><h1>${esc(title)}</h1><p>${esc(description)}</p>
    <a class="button" href="${esc(href)}">Вернуться</a></main>`);
}

export function json(payload, status = 200) {
  return Response.json(payload, { status, headers: privateHeaders });
}

export function redirect(location, headers = {}) {
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: location, ...headers } });
}

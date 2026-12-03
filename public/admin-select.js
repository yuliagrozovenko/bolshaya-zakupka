export function adminSelects(dashboard) {
  const list = document.createElement("ul");
  list.id = "admin-select-options";
  list.className = "admin-select-options";
  list.setAttribute("role", "listbox");
  list.hidden = true;
  dashboard.append(list);

  let sequence = 0;
  let open;
  let cursor;
  let search = "";
  let lastKey = 0;

  function close(commit = false) {
    if (!open) return;
    const { button, select } = open;
    open = undefined;
    button.setAttribute("aria-expanded", "false");
    button.removeAttribute("aria-activedescendant");
    list.hidden = true;
    if (commit && cursor >= 0 && select.selectedIndex !== cursor) {
      select.selectedIndex = cursor;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function position() {
    if (!open) return;
    const { button } = open;
    const anchor = button.getBoundingClientRect();
    const frame = button.closest(".admin-content").getBoundingClientRect();
    const viewport = window.visualViewport;
    const topEdge = viewport?.offsetTop ?? 0;
    const bottomEdge = topEdge + (viewport?.height ?? document.documentElement.clientHeight);
    if (!anchor.width || anchor.bottom <= Math.max(frame.top, topEdge) || anchor.top >= Math.min(frame.bottom, bottomEdge)) {
      close();
      return;
    }
    list.style.width = `${anchor.width}px`;
    const below = bottomEdge - anchor.bottom - 12;
    const above = anchor.top - topEdge - 12;
    const placeAbove = below < list.scrollHeight && above > below;
    list.style.left = `${anchor.left}px`;
    list.style.maxHeight = `${Math.max(0, placeAbove ? above : below)}px`;
    list.style.top = `${placeAbove ? anchor.top - list.offsetHeight - 4 : anchor.bottom + 4}px`;
  }

  function highlight(index) {
    cursor = index;
    const option = list.children[index];
    list.querySelector("[data-active]")?.removeAttribute("data-active");
    if (!option) return;
    option.dataset.active = "";
    open.button.setAttribute("aria-activedescendant", option.id);
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    const end = option.offsetTop + option.offsetHeight;
    if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight;
  }

  function show(field) {
    close();
    open = field;
    search = "";
    list.replaceChildren(...field.options.map((option, index) => {
      const item = document.createElement("li");
      item.id = `${list.id}-${index}`;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(option.selected));
      if (option.disabled) item.setAttribute("aria-disabled", "true");
      item.dataset.option = String(index);
      item.textContent = option.label;
      return item;
    }));
    list.setAttribute("aria-labelledby", field.label.id);
    list.hidden = false;
    list.scrollTop = 0;
    field.button.setAttribute("aria-expanded", "true");
    position();
    if (open) highlight(field.select.selectedIndex);
  }

  function keyboard(event, field) {
    const { key } = event;
    const expanded = open === field;
    if (key === "Tab" || key === "Escape") {
      if (!expanded) return;
      if (key === "Escape") event.preventDefault();
      close(key === "Tab");
      return;
    }
    if (key === "Enter" || key === " ") {
      if (!expanded) return; // A closed button opens through its native click.
      event.preventDefault();
      close(true);
      return;
    }
    const moves = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10, Home: -Infinity, End: Infinity };
    const move = moves[key];
    const typed = key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey;
    if (move === undefined && !typed) return;
    event.preventDefault();
    if (expanded && event.altKey && key === "ArrowUp") {
      close(true);
      return;
    }
    if (!expanded) show(field);
    if (open !== field) return;
    if (typed) {
      const now = performance.now();
      const letter = key.toLocaleLowerCase("ru");
      search = now - lastKey < 600 ? search + letter : letter;
      lastKey = now;
      const repeated = [...search].every((char) => char === letter);
      const prefix = repeated ? letter : search;
      const indices = field.enabled;
      const start = indices.indexOf(cursor) + (repeated ? 1 : 0);
      const found = [...indices.slice(start), ...indices.slice(0, start)].find((index) =>
        field.options[index].label.toLocaleLowerCase("ru").startsWith(prefix));
      if (found !== undefined) highlight(found);
      return;
    }
    if (!expanded && key === "ArrowDown") return;
    const index = Math.max(0, Math.min(field.enabled.length - 1, field.enabled.indexOf(cursor) + move));
    if (field.enabled[index] !== undefined) highlight(field.enabled[index]);
  }

  function enhance(root) {
    for (const select of root.querySelectorAll("select:not([hidden]):not([multiple])")) {
      const label = select.closest("label");
      const name = label && Array.from(label.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      const options = Array.from(select.options);
      const enabled = options.flatMap((option, index) => option.disabled ? [] : [index]);
      if (!name || !enabled.length || select.disabled) continue;

      const id = `admin-select-${++sequence}`;
      const title = document.createElement("span");
      title.id = id + "-label";
      title.textContent = name.textContent.trim();
      name.replaceWith(title);
      const button = document.createElement("button");
      button.id = id;
      button.type = "button";
      button.className = "admin-select-button";
      button.setAttribute("role", "combobox");
      button.setAttribute("aria-labelledby", `${title.id} ${id}-value`);
      button.setAttribute("aria-haspopup", "listbox");
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-controls", list.id);
      const description = select.getAttribute("aria-describedby");
      if (description) button.setAttribute("aria-describedby", description);
      const value = document.createElement("span");
      value.id = id + "-value";
      const icon = document.createElement("span");
      icon.className = "admin-chevron";
      icon.setAttribute("aria-hidden", "true");
      button.append(value, icon);
      const update = () => { value.textContent = select.selectedOptions[0]?.label || ""; };
      update();

      const field = { button, label: title, select, options, enabled };
      button.addEventListener("click", () => { if (open === field) close(); else show(field); });
      button.addEventListener("keydown", (event) => keyboard(event, field));
      button.addEventListener("focusout", () => { if (open === field) close(); });
      select.addEventListener("change", update);
      select.addEventListener("invalid", () => button.focus());
      label.htmlFor = button.id;
      select.after(button);
      select.hidden = true;
    }
  }

  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("click", (event) => {
    const item = event.target.closest("[data-option]");
    if (!open || !item || item.hasAttribute("aria-disabled")) return;
    highlight(Number(item.dataset.option));
    close(true);
  });
  document.addEventListener("pointerdown", (event) => {
    if (open && !open.button.contains(event.target) && !list.contains(event.target)) close();
  });
  window.addEventListener("resize", position);
  window.addEventListener("scroll", (event) => { if (event.target !== list) position(); }, true);
  window.visualViewport?.addEventListener("resize", position);
  return { enhance, close };
}

// Adds three things to Compass's "My Tasks" widget on the homepage:
//   - Hover: a task name that is cut off shows in full when you point at it.
//   - Sub-tasks: a task named "Seventh Heaven newsletter | print | laminate" shows as
//     "Seventh Heaven newsletter" with two sub-tasks below it. Each sub-task has its own tick box.
//     A tick is kept in this browser only, and it never ticks, opens or changes the main task.
//     " | " separates the parts because task names often use " - " as normal punctuation.
//   - Due dates: the row of a task that isn't done is orange when it is due today and yellow
//     when it is due in the next 2 school days. Overdue tasks are left to Compass's own colours.
//     The due date's hover text says how late or how soon.
//
// The widget is a React (MUI) card, [data-testid="my-tasks-widget"]. Each task is a
// [data-testid="my-tasks-row"] with the task ID in data-task-id and data-done="true" when it is
// ticked. The name is [data-testid="my-tasks-name"] (clicking it edits the task) and the due date
// is [data-testid="my-tasks-due"], with text like "2 Nov" and an aria-label like
// "Due Overdue · Mon 2 Nov". React draws a row again when its task changes, so a
// MutationObserver applies the changes again. Only the text of the name is shortened, so
// Compass's editor still gets the full name with the " | " parts.
// This makes no Compass calls: everything comes from the widget.

// --- due dates (no page needed, so the tests can load these) ------------------------------
globalThis.CompassTaskExtras = (() => {
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  // A real date only (no 31 February).
  const ymd = (y, m, d) => {
    const out = new Date(y, m, d);
    return out.getFullYear() === y && out.getMonth() === m && out.getDate() === d ? out : null;
  };

  // A day and month with no year: the year (last, this or next) whose date has the weekday in
  // the text ("Mon 2 Nov"), or else the date nearest to now, so "5 Jan" in December is next year.
  function noYear(text, month, day, now) {
    const wd = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i.exec(text);
    const y = now.getFullYear();
    const all = [y, y + 1, y - 1].map((yy) => ymd(yy, month, day)).filter(Boolean);
    const fit = wd ? all.filter((c) => c.getDay() === WEEKDAYS[wd[1].toLowerCase()]) : [];
    return (fit.length ? fit : all).reduce((best, c) => (best && Math.abs(best - now) <= Math.abs(c - now) ? best : c), null);
  }

  // A due date as a local date at midnight, or null. now gives the year when the text has none.
  //   "/Date(1792022400000+0800)/", "2026-10-20", "2026-10-20T00:00:00" (read as local time),
  //   an ISO time with a zone, "20/10/2026", "20/10/26", "Tue 20/10", "20 Oct 2026", "20 Oct",
  //   "Mon 2 Nov", "Today", "Tomorrow", "Yesterday".
  function parseDue(value, now = new Date()) {
    if (value == null) return null;
    const t = String(value).replace(/ /g, " ").trim();
    if (!t) return null;
    const rel = { yesterday: -1, today: 0, tomorrow: 1 }[t.toLowerCase()];
    if (rel !== undefined) return new Date(now.getFullYear(), now.getMonth(), now.getDate() + rel);
    let m = /\/Date\((-?\d+)/.exec(t);
    if (m) return midnight(new Date(Number(m[1])));
    m = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00(?::00(?:\.0+)?)?)?$/.exec(t);
    if (m) return ymd(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (/^\d{4}-\d{2}-\d{2}T/.test(t)) { const d = new Date(t); return isNaN(d) ? null : midnight(d); }
    m = /(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?:\s|$)/.exec(t);
    if (m) {
      if (!m[3]) return noYear(t, Number(m[2]) - 1, Number(m[1]), now);
      return ymd(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    }
    m = /(?:^|\s)(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?(?:\s+(\d{4}))?(?:\s|$)/.exec(t);
    if (m && m[2].toLowerCase() in MONTHS) {
      const month = MONTHS[m[2].toLowerCase()];
      return m[3] ? ymd(Number(m[3]), month, Number(m[1])) : noYear(t, month, Number(m[1]), now);
    }
    return null;
  }

  const SOON_SCHOOL_DAYS = 2;
  // "overdue" (before today), "today", "soon" (in the next 2 school days, Monday to Friday) or null.
  function dueLevel(due, now = new Date()) {
    if (!due) return null;
    const today = midnight(now), day = midnight(due);
    if (day < today) return "overdue";
    if (day.getTime() === today.getTime()) return "today";
    let schoolDays = 0;
    for (let d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1); schoolDays < SOON_SCHOOL_DAYS || d <= day;
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      if (d.getDay() >= 1 && d.getDay() <= 5) schoolDays++;
      if (d.getTime() === day.getTime()) return schoolDays <= SOON_SCHOOL_DAYS ? "soon" : null;
      if (schoolDays > SOON_SCHOOL_DAYS) return null;
    }
    return null;
  }

  // The due date's hover text: "Overdue by 2 days", "Due today", "Due Mon 20 Oct".
  function dueText(due, now = new Date()) {
    if (!due) return "";
    const days = Math.round((midnight(now) - midnight(due)) / 86400000);
    if (days > 0) return `Overdue by ${days} day${days === 1 ? "" : "s"}`;
    if (days === 0) return "Due today";
    return "Due " + due.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  }

  // The date part of the due date's aria-label: "Due Overdue · Mon 2 Nov" -> "Mon 2 Nov".
  const dueLabelDate = (label) => String(label || "").split("·").pop().replace(/^\s*due\b/i, "").trim();

  return { parseDue, dueLevel, dueText, dueLabelDate };
})();

(() => {
  if (typeof location === "undefined" || typeof document === "undefined") return; // loaded by the tests
  const path = location.pathname.toLowerCase();
  if (!(path === "/" || path === "/default.aspx") || window.__compassTaskExtras) return;
  window.__compassTaskExtras = true;
  const { parseDue, dueLevel, dueText, dueLabelDate } = globalThis.CompassTaskExtras;

  const SEP = /\s+\|\s+/;
  const CHECKS_KEY = "taskSubChecks"; // { "<task id>": ["<ticked sub-task text>", …] }
  const ROWS = '[data-testid="my-tasks-widget"] [data-testid="my-tasks-row"][data-task-id]';
  const NAME = '[data-testid="my-tasks-name"]';
  const DUE = '[data-testid="my-tasks-due"]';
  const LEVELS = ["today", "soon"]; // not "overdue": Compass colours those itself

  const style = document.createElement("style");
  style.textContent = `
    .ext-subtasks { list-style: none; margin: 2px 0 2px; padding: 0 0 0 2px; font-size: 12px; line-height: 1.4; cursor: default; }
    .ext-subtasks li { display: flex; align-items: flex-start; gap: 6px; padding: 1px 0; }
    .ext-subtasks input { margin: 2px 0 0; flex: none; cursor: pointer; }
    .ext-subtasks label { cursor: pointer; white-space: normal; overflow-wrap: anywhere; }
    .ext-subtasks li.done label { text-decoration: line-through; opacity: 0.6; }
    /* The row must grow to fit its sub-tasks. */
    [data-testid="my-tasks-row"].ext-has-subs { align-items: flex-start; height: auto; }
    /* Due dates: soft tints, so the task text stays easy to read. */
    [data-testid="my-tasks-row"].ext-due-today { background-color: #FFF1E0 !important; }
    [data-testid="my-tasks-row"].ext-due-soon { background-color: #FFF8D6 !important; }
    [data-testid="my-tasks-row"].ext-due-today:hover { background-color: #FDE3C4 !important; }
    [data-testid="my-tasks-row"].ext-due-soon:hover { background-color: #FCEFB4 !important; }
    [data-testid="my-tasks-row"][class*="ext-due-"] { color: #202124; }
  `;
  document.head.append(style);

  const norm = (t) => String(t || "").replace(/\s+/g, " ").trim();
  let checks = {};
  const saveChecks = () => { try { chrome.storage.local.set({ [CHECKS_KEY]: checks }); } catch (_) {} };

  // --- sub-tasks -----------------------------------------------------------------------
  function subList(id, subs) {
    const ul = document.createElement("ul");
    ul.className = "ext-subtasks";
    const ticked = new Set(checks[id] || []);
    subs.forEach((text, i) => {
      const li = document.createElement("li");
      const cbId = `ext-sub-${id}-${i}`;
      const cb = Object.assign(document.createElement("input"), { type: "checkbox", id: cbId, checked: ticked.has(text) });
      const label = Object.assign(document.createElement("label"), { htmlFor: cbId, textContent: text });
      li.classList.toggle("done", cb.checked);
      cb.onchange = () => {
        const now = new Set(checks[id] || []);
        if (cb.checked) now.add(text); else now.delete(text);
        checks = { ...checks, [id]: [...now] };
        li.classList.toggle("done", cb.checked);
        ul.dataset.key = checks[id].join("\u0001"); // up to date, so the list isn't drawn again
        saveChecks();
      };
      li.append(cb, label);
      ul.append(li);
    });
    // Keep every event inside the list away from the row (React listens at the page's root).
    for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup", "keydown"]) {
      ul.addEventListener(type, (e) => e.stopPropagation());
    }
    return ul;
  }

  // Sets the name's text without replacing React's text node, so React can still update it.
  function setText(el, text) {
    const node = el.firstChild;
    if (node && node.nodeType === 3 && node === el.lastChild) node.nodeValue = text;
    else el.textContent = text;
  }

  function applySubtasks(row, id, name) {
    const text = norm(name.textContent);
    const same = name.dataset.extId === id && name.dataset.extMain === text; // React hasn't drawn it again
    const old = name.nextElementSibling?.classList.contains("ext-subtasks") ? name.nextElementSibling : null;
    if (same) {
      if (!name.dataset.extSubs) return;
      if (old && old.dataset.key === (checks[id] || []).join("\u0001")) return;
    }
    const full = same ? name.dataset.extFull : text;
    const [main, ...rest] = full.split(SEP);
    const subs = rest.filter(Boolean);
    name.title = subs.length ? `${main}\n${subs.map((s) => `• ${s}`).join("\n")}` : full;
    name.dataset.extId = id;
    name.dataset.extFull = full;
    name.dataset.extMain = subs.length ? main : full;
    name.dataset.extSubs = subs.length ? "1" : "";
    old?.remove();
    row.classList.toggle("ext-has-subs", subs.length > 0);
    if (!subs.length) return;
    if (text !== main) setText(name, main);
    const ul = subList(id, subs);
    ul.dataset.key = (checks[id] || []).join("\u0001");
    name.after(ul);
  }

  // --- due dates -----------------------------------------------------------------------
  function applyDue(row, now) {
    const cell = row.querySelector(DUE);
    const done = row.dataset.done === "true";
    const due = cell ? parseDue(dueLabelDate(cell.getAttribute("aria-label")), now) || parseDue(cell.textContent, now) : null;
    const level = done ? null : dueLevel(due, now);
    for (const l of LEVELS) row.classList.toggle(`ext-due-${l}`, l === level);
    if (cell) cell.title = !done && due ? dueText(due, now) : "";
  }

  function apply() {
    const now = new Date();
    for (const row of document.querySelectorAll(ROWS)) {
      const id = row.dataset.taskId;
      const name = row.querySelector(NAME);
      if (name) applySubtasks(row, id, name);
      else {
        // The name is being edited: take away the sub-tasks until it is shown again.
        row.querySelector(".ext-subtasks")?.remove();
        row.classList.remove("ext-has-subs");
      }
      applyDue(row, now);
    }
  }

  let pending = 0;
  function schedule(ms = 100) { if (!pending) pending = setTimeout(() => { pending = 0; apply(); }, ms); }
  const observer = new MutationObserver((list) => {
    // Ignore the changes this script makes inside its own lists.
    if (list.every((m) => m.target.nodeType === 1 && m.target.closest?.(".ext-subtasks"))) return;
    schedule();
  });

  try {
    chrome.storage.local.get([CHECKS_KEY], (r) => {
      checks = r?.[CHECKS_KEY] && typeof r[CHECKS_KEY] === "object" ? r[CHECKS_KEY] : {};
      apply();
      // data-done and the due date's aria-label change without a new row when a task is ticked
      // or its date changes.
      observer.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ["data-done", "aria-label", "data-task-id"],
      });
      // Once a minute, so a task turns orange at midnight without a reload.
      setInterval(() => { if (document.visibilityState === "visible") apply(); }, 60 * 1000);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !(CHECKS_KEY in changes)) return;
      checks = changes[CHECKS_KEY].newValue || {};
      schedule();
    });
  } catch (_) {}
})();

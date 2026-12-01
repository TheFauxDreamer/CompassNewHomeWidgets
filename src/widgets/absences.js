// "Unexplained absences" widget: the students with an unapproved code (Unexplained, Absent All
// Day, Truant, …) today (AM, or PM after the switch, as in the Attendance chart), in year groups, so the office
// can contact the families. The data comes from data.js (loadAbsences): the half-day grid with
// the names, and today's unmarked rolls. Students in an unmarked roll aren't listed: the footer
// says how many there are.
globalThis.CompassAbsencesUI = (() => {
  const REFRESH_MINUTES = 15;
  const LIST_HEIGHT = 232; // Fixed, so that the card does not change size.
  const UNAPPROVED = "#B84A00"; // the Unapproved absence colour of the Attendance chart

  const CSS_EXTRA = `
    .summary { display: flex; align-items: baseline; gap: 8px; margin: 2px 0 8px; height: 36px; white-space: nowrap; overflow: hidden; }
    .summary .what { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .big { font-size: 2rem; line-height: 1; font-weight: 600; color: #203249; font-variant-numeric: tabular-nums; }
    .big.err { color: #b3261e; font-size: 1rem; font-weight: 600; }
    .what { font-size: 1rem; font-weight: 500; }
    .meta { color: #5f6368; margin-left: auto; font-size: 12px; white-space: nowrap; }
    .list { height: ${LIST_HEIGHT}px; overflow-y: auto; margin: 0 -4px; padding: 0 4px; }
    .year { position: sticky; top: 0; background: #fff; display: flex; justify-content: space-between; gap: 8px;
      font-size: 12px; font-weight: 600; color: #3E4B62; padding: 6px 0 3px; border-bottom: 1px solid #DADCE0; }
    .year .count { color: #5f6368; font-weight: 500; }
    .row { display: flex; gap: 10px; align-items: center; padding: 5px 0; border-top: 1px solid #EAEBEE; }
    .year + .row { border-top: 0; }
    .name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .name a { color: #203249; font-weight: 600; font-size: 14px; text-decoration: none; }
    .name a:hover { color: #0E6CD9; text-decoration: underline; }
    .code { flex: none; min-width: 22px; text-align: center; border-radius: 4px; padding: 1px 5px; font-weight: 600; font-size: 12px;
      color: #fff; background: ${UNAPPROVED}; font-family: ui-monospace, Consolas, monospace; }
    .status { flex: none; color: #5f6368; font-size: 12px; max-width: 45%; }
    .empty { height: 100%; display: flex; flex-direction: column; gap: 6px; align-items: center; justify-content: center; text-align: center; color: #5f6368; }
    .empty svg { width: 40px; height: 40px; fill: #9aa0a6; }
    .empty.err svg { fill: #b3261e; }
    .foot { color: #5f6368; font-size: 12px; margin-top: 6px; height: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sk { background: linear-gradient(90deg, #EEF0F3 25%, #F6F7F9 50%, #EEF0F3 75%); background-size: 200% 100%;
      animation: shimmer 1.2s linear infinite; border-radius: 6px; }
    .yrow { align-items: center; justify-content: space-between; gap: 8px; }
    @keyframes shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
  `;
  // Material "check_circle" / "warning"
  const OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2m-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8z"/></svg>';
  const WARN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z"/></svg>';

  const fmtTime = (d) => d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "").toLowerCase();
  const fmtDay = (d) => d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  // "yyyy/mm/dd" -> Date (local)
  const parseDay = (s) => { const [y, m, d] = String(s).split("/").map(Number); return new Date(y, m - 1, d); };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function mount(host, { preview = false } = {}) {
    const A = globalThis.CompassAttendance;
    const { CSS, ICONS } = globalThis.CompassTheme;
    const root = host.shadowRoot || host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${CSS}${globalThis.CompassYears.CSS}${CSS_EXTRA}</style>
      <div class="wrap widget">
        <header>
          <h1>Unexplained absences</h1>
          ${preview ? "" : `<button id="refresh" title="Refresh now">${ICONS.refresh}</button>`}
        </header>
        <div class="yrow" id="yrow"></div>
        <div class="yarea" id="yarea">
          <div class="summary" id="summary"></div>
          <div class="list" id="list"></div>
        </div>
        <div class="foot" id="foot"></div>
      </div>`;
    const $ = (id) => root.getElementById(id);
    const N = globalThis.CompassNames;
    N.attach(root);
    const footText = () => `Refreshes every ${REFRESH_MINUTES} min`;
    const setFoot = (text, title = text) => { $("foot").textContent = text; $("foot").title = title; };

    let lastLoaded = 0;
    let busy = false;
    let lastData = null; // the result of loadAbsences

    // --- year-group or Compass group filter (its own selection) ---
    const YEARS_KEY = "absencesYearGroups"; // array of year names; null = all; or a group selection (groups.js)
    const G = globalThis.CompassGroups;
    let years = null;
    const groupMembers = G.tracker(() => { if (lastData) render(); });
    const { sort: sortYears, label: yearsLabel } = globalThis.CompassYears;

    function yearOptions() {
      const set = new Set(lastData?.years || []);
      if (Array.isArray(years)) for (const y of years) set.add(y);
      return sortYears(set);
    }

    const yearFilter = globalThis.CompassYears.filter({ onChange: (next) => setYears(next, true), groups: G });
    $("yrow").prepend(yearFilter.chip);
    $("yarea").append(yearFilter.panel);
    const showYears = () => yearFilter.set(lastData ? yearOptions() : [], years);

    function setYears(next, save) {
      next = G.validSelection(next);
      years = Array.isArray(next) ? sortYears(next) : next;
      if (save) { try { chrome.storage.local.set({ [YEARS_KEY]: years }); } catch (_) {} }
      showYears();
      if (lastData) render();
    }
    showYears();
    try {
      chrome.storage.local.get([YEARS_KEY], (r) => { if (G.validSelection(r?.[YEARS_KEY])) setYears(r[YEARS_KEY], false); });
      const onChanged = (changes, area) => {
        if (!host.isConnected && !host.parentNode) { chrome.storage.onChanged.removeListener(onChanged); return; }
        if (area === "local" && YEARS_KEY in changes) {
          const next = changes[YEARS_KEY].newValue ?? null;
          if (JSON.stringify(next) !== JSON.stringify(years)) setYears(next, false);
        }
      };
      chrome.storage.onChanged.addListener(onChanged);
    } catch (_) {}

    function setSummary(big, what, meta, cls = "") {
      const s = $("summary");
      s.textContent = "";
      s.append(el("span", "big " + cls, big), el("span", "what", what), el("span", "meta", meta));
    }

    // Placeholder rows with the same height as the real list, so that nothing moves.
    function skeleton() {
      setSummary("", "", fmtDay(new Date()));
      $("summary").prepend(Object.assign(el("span", "sk"), { style: "width:150px;height:28px;display:inline-block" }));
      const list = $("list");
      list.textContent = "";
      for (let i = 0; i < 7; i++) {
        const row = el("div", "row");
        row.append(Object.assign(el("div", "sk"), { style: `height:14px;width:${55 - i * 5}%;margin:5px 0` }),
          Object.assign(el("div", "sk"), { style: "height:16px;width:22px;margin-left:auto" }));
        list.append(row);
      }
    }

    function message(big, what, meta, text, { error = false } = {}) {
      setSummary(big, what, meta, error ? "err" : "");
      const list = $("list");
      list.textContent = "";
      const box = el("div", "empty" + (error ? " err" : ""));
      box.innerHTML = error ? WARN : OK;
      box.append(el("div", null, text));
      list.append(box);
    }

    function renderList(groups) {
      const list = $("list");
      list.textContent = "";
      for (const g of groups) {
        const head = el("div", "year");
        head.append(el("span", null, g.year), el("span", "count", String(g.rows.length)));
        list.append(head);
        for (const r of g.rows) {
          const row = el("div", "row");
          const name = el("div", "name");
          const a = el("a", null, r.name || `Student ${r.userId}`);
          a.href = `/Records/User.aspx?userId=${encodeURIComponent(r.userId)}`;
          a.target = "_blank";
          a.rel = "noopener";
          a.title = "Open the student's profile";
          name.append(a);
          const code = el("span", "code", r.code || "?");
          code.title = r.statusName || "Unapproved absence";
          const status = el("span", "status", r.statusName); // .status (theme.js) keeps it on one line
          row.append(name, status, code);
          list.append(row);
        }
      }
    }

    function render() {
      let users = null;
      if (G.isGroups(years)) {
        try { users = groupMembers.get(years); }
        catch (e) { message("", "Couldn't load the group", fmtDay(new Date()), e.message || String(e), { error: true }); return; }
        if (!users) { skeleton(); return; } // render() runs again when the members arrive
      }
      const keep = (r) => (users ? users.has(r.userId) : Array.isArray(years) ? years.includes(r.yearLevelString) : true);
      const d = lastData;
      if (d.noSchool) {
        const what = d.noSchool.note || "No school today";
        message("0", "unexplained", fmtDay(d.now), `${what} · no attendance today`);
        setFoot(`Updated ${fmtTime(d.now)} · ${footText().toLowerCase()}`);
        return;
      }
      let rows = d.rows.filter(keep);
      if (N.on()) rows = rows.map((r) => ({ ...r, name: N.person(r.name), lastName: "" })); // test names, sorted by the shown name
      const waiting = d.waiting.filter(keep).length;
      const meta = `${d.half.toUpperCase()} · ${fmtDay(parseDay(d.date))}`; // always today
      if (!rows.length) {
        const which = users ? ` for ${G.label(years)}`
          : years === null ? "" : ` for ${years.length ? yearsLabel(years) : "the selected year groups"}`;
        message("0", "unexplained", meta, `No unexplained absences today${which}`);
      } else {
        setSummary(String(rows.length), rows.length === 1 ? "unexplained absence" : "unexplained absences", meta);
        renderList(A.groupAbsences(rows));
      }
      const notes = [];
      if (waiting) notes.push(`${waiting} in unmarked rolls (not listed)`);
      if (d.unmarkedError) notes.push("couldn't check the unmarked rolls");
      notes.push(`updated ${fmtTime(d.now)}`);
      const text = notes.join(" · ");
      setFoot(text[0].toUpperCase() + text.slice(1),
        [text, waiting ? "Students in a roll that isn't marked yet count as Not marked, as in the Attendance chart." : "", d.unmarkedError].filter(Boolean).join("\n"));
    }

    // quiet: keep the current list on the screen while the widget loads (automatic refresh).
    async function refresh({ quiet = false } = {}) {
      if (busy) return;
      busy = true;
      if (!quiet || !lastData) skeleton();
      if (!lastLoaded) setFoot(footText());
      try {
        lastData = await A.loadAbsences();
        groupMembers.reset(); // ask for the group members again (cached for a few minutes)
        render();
        showYears(); // The year list can have more years now.
      } catch (e) {
        if (quiet && lastData) {
          setFoot(`Couldn't refresh · trying again in ${REFRESH_MINUTES} min`, e.message || String(e));
        } else {
          lastData = null;
          message("", "Couldn't load the absences", fmtDay(new Date()), e.message || String(e), { error: true });
          setFoot(`Will try again in ${REFRESH_MINUTES} min`);
        }
      } finally {
        lastLoaded = Date.now();
        busy = false;
      }
    }

    if (preview) {
      skeleton();
      setFoot("Preview – the live list shows on the homepage");
      return {};
    }

    $("refresh").onclick = () => refresh();
    refresh();
    const offNames = N.onChange(() => { showYears(); if (lastData && !busy) render(); });

    // Automatic refresh. Browsers slow the timers in background tabs, thus the widget also
    // refreshes when the user opens the tab again.
    const due = () => Date.now() - lastLoaded >= REFRESH_MINUTES * 60 * 1000;
    const onVisible = () => { if (document.visibilityState === "visible" && due()) refresh({ quiet: true }); };
    const timer = setInterval(onVisible, 30 * 1000);
    document.addEventListener("visibilitychange", onVisible);
    return { refresh, stop: () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); offNames(); } };
  }

  return { mount, REFRESH_MINUTES };
})();

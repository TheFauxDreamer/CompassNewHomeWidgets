// "Suspended on site" widget: the students whose suspension is active today but who are marked
// present (or on an educational activity) on a roll, or who signed in at the office or kiosk.
// The suspensions come from the attendance notes with the Suspended code (Organise >
// Attendance > Attendance notes), which hold the start and finish of each suspension.
globalThis.CompassSuspensions = (() => {
  const REFRESH_MINUTES = 5;
  const SUSPENDED_ID = 570; // the Suspended (Z) code, as in STATUSES in attendance/data.js
  const PAGE_SIZE = 100;
  const MAX_PAGES = 10;
  const RANGE_DAYS = 90; // Compass gives only the notes that fall entirely inside the range.
  const AT_SCHOOL = new Set(["present", "offsite"]); // the mark groups that count as at school

  async function post(path, body) {
    const res = await fetch(path, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify(body),
    });
    if (res.redirected || res.status === 401 || res.status === 403) {
      throw new Error("Compass didn't accept the request. Check you're still logged in.");
    }
    if (!res.ok) throw new Error(`Compass returned HTTP ${res.status}`);
    try { return await res.json(); }
    catch (_) { throw new Error("Compass returned something that wasn't JSON. Your session may have expired."); }
  }

  const pad2 = (n) => String(n).padStart(2, "0");
  const midnight = (d, days = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
  const stamp = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T00:00:00`;
  const fmtTime = (d) => d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "").toLowerCase();

  // The name that the notes filter uses for the Suspended code: the code's short name. Fetched
  // one time for each page.
  let reasonPromise = null;
  function fetchReason() {
    reasonPromise ||= post("/Services/Attendance.svc/GetNotesForStaffApprovingStudents", { page: 1, start: 0, limit: 100 })
      .then((json) => {
        const code = (Array.isArray(json?.d) ? json.d : []).find((c) => c.id === SUSPENDED_ID);
        return String(code?.shortName || code?.n || "").trim() || "Suspended";
      })
      .catch(() => { reasonPromise = null; return "Suspended"; });
    return reasonPromise;
  }

  // The body of one page of the school's attendance notes (the same call as the Attendance
  // notes list in Organise > Attendance). userId 0: all students.
  function notesBody(mode, reason, now, page, limit = PAGE_SIZE) {
    const filter = [
      { property: "start", value: stamp(midnight(now, -RANGE_DAYS)), type: ">=" },
      { property: "finish", value: stamp(midnight(now, RANGE_DAYS + 1)), type: "<=" },
      { property: "reason", value: reason },
    ];
    return { userId: 0, authorisationMode: mode, status: 1, yearLevelId: null, formGroup: null, houseId: null, customGroupId: null,
      page, start: (page - 1) * limit, limit, filter: JSON.stringify(filter) };
  }

  // Every Suspended note near today. authorisationMode 1 and 2 are the two lists of the notes
  // page (2 holds the notes that wait for review).
  async function fetchNotes(now = new Date()) {
    const reason = await fetchReason();
    const items = [];
    for (const mode of [1, 2]) {
      let got = 0;
      for (let page = 1; page <= MAX_PAGES; page++) {
        const json = await post("/Services/Attendance.svc/GetParentApprovalsFiltered?sessionstate=readonly", notesBody(mode, reason, now, page));
        const d = json?.d;
        if (!d || !Array.isArray(d.data)) throw new Error("Couldn't read the attendance notes from Compass.");
        items.push(...d.data);
        got += d.data.length;
        if (!d.data.length || got >= (d.total ?? 0)) break;
      }
    }
    return items;
  }

  // The suspensions that cover part of today, one entry for each note:
  // [{ id, userId, name, yearLevelId, start, finish }]. Deleted and not-approved notes are left out.
  function activeToday(notes, now = new Date()) {
    const { parseDate, displayName } = globalThis.CompassMovements;
    const from = midnight(now), to = midnight(now, 1);
    const seen = new Set();
    const out = [];
    for (const n of notes) {
      if (n.deletedDate || n.deletedDateString || n.approvalStatus === 3 || seen.has(n.id)) continue;
      const start = parseDate(n.startString, n.start), finish = parseDate(n.finishString, n.finish);
      const userId = Number(n.studentUserId);
      if (!start || !finish || !userId || !(start < to && finish > from)) continue;
      seen.add(n.id);
      out.push({ id: n.id, userId, name: displayName(n.studentName), yearLevelId: n.studentYearLevelId ?? null, start, finish });
    }
    return out;
  }

  // The suspended students who are at school today, by year group (in school order) and then name.
  // suspensions: from activeToday(). day: from CompassAttendance.loadDay() (or null). arrivals: the
  // raw rows of CompassMovements.load(). yearNames: Map(year level id -> name).
  // Gives [{ userId, name, year, until, events: [{ at: Date, text }] }]. A mark counts only when
  // its half or period overlaps the suspension, and a sign-in only when it is inside it.
  function alerts(suspensions, day, arrivals = [], yearNames = new Map(), now = new Date()) {
    const { parseDate } = globalThis.CompassMovements;
    const byUid = new Map();
    for (const s of suspensions) {
      const p = byUid.get(s.userId) || { userId: s.userId, name: s.name, year: yearNames.get(s.yearLevelId) || "", spans: [], events: [] };
      p.spans.push({ start: s.start, finish: s.finish });
      byUid.set(s.userId, p);
    }
    const overlaps = (p, a, b) => p.spans.some((s) => a < s.finish && b > s.start);

    for (const st of day?.students || []) {
      const p = byUid.get(Number(st.userId));
      if (!p) continue;
      if (st.yearLevelString) p.year = st.yearLevelString;
      st.statuses.forEach((mark, i) => {
        const period = day.periods[i];
        if (!mark || !period || !AT_SCHOOL.has(mark.category) || !overlaps(p, period.start, period.finish)) return;
        p.events.push({ at: period.start, text: `${mark.name || "Present"} (${period.name})` });
      });
    }
    const today = now.toDateString();
    for (const a of arrivals) {
      const p = byUid.get(Number(a.uid));
      const t = parseDate(a.t, a.timestamp);
      if (!p || a.ct !== 1 || !t || t.toDateString() !== today || !p.spans.some((s) => s.start <= t && t < s.finish)) continue;
      p.events.push({ at: t, text: `Signed in ${fmtTime(t)}` });
    }

    const rank = globalThis.CompassYears.rank;
    return [...byUid.values()]
      .filter((p) => p.events.length)
      .map(({ spans, events, ...p }) => ({ ...p, until: new Date(Math.max(...spans.map((s) => s.finish))), events: events.sort((a, b) => a.at - b.at) }))
      .sort((a, b) => rank(a.year) - rank(b.year) || a.year.localeCompare(b.year) || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  }

  // The desktop notifications to send for rows from alerts(): one for each event that hasn't
  // had one today. sent: the keys already sent (see NOTIFIED_KEY in the widget).
  // Gives [{ key, userId, title, message }].
  const eventKey = (date, userId, e) => `${date}|${userId}|${e.text}`;
  function newNotifications(rows, sent, now = new Date()) {
    const date = now.toDateString();
    const fmtDay = (d) => d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
    const out = [];
    for (const r of rows) {
      for (const e of r.events) {
        const key = eventKey(date, r.userId, e);
        if (sent.has(key)) continue;
        out.push({ key, userId: r.userId, title: "Suspended student on site",
          message: `${r.name}${r.year ? ` (${r.year})` : ""}: ${e.text}. Suspended until ${fmtDay(r.until)}.` });
      }
    }
    return out;
  }

  // The suspensions of today, and (only when there are any) today's marks and sign-ins.
  // Gives { suspensions, day, arrivals, yearNames, now, problems: [text] }.
  async function load(now = new Date()) {
    const suspensions = activeToday(await fetchNotes(now), now);
    const out = { suspensions, day: null, arrivals: [], yearNames: new Map(), now, problems: [] };
    if (!suspensions.length) return out;
    const [day, moves] = await Promise.allSettled([globalThis.CompassAttendance.loadDay(now), globalThis.CompassMovements.load(now)]);
    if (day.status === "rejected" && moves.status === "rejected") throw day.reason;
    if (day.status === "fulfilled") out.day = day.value; else out.problems.push(`Couldn't read the rolls: ${day.reason?.message || day.reason}`);
    if (moves.status === "fulfilled") { out.arrivals = moves.value.items; out.yearNames = moves.value.yearNames; }
    else out.problems.push(`Couldn't read the sign-ins: ${moves.reason?.message || moves.reason}`);
    return out;
  }

  return { load, fetchNotes, notesBody, activeToday, alerts, newNotifications, SUSPENDED_ID, REFRESH_MINUTES };
})();

globalThis.CompassSuspensionsUI = (() => {
  const LIST_HEIGHT = 232; // Fixed, so that the card does not change size.

  const CSS_EXTRA = `
    .summary { display: flex; align-items: baseline; gap: 8px; margin: 2px 0 8px; height: 36px; white-space: nowrap; overflow: hidden; }
    .summary .what { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .big { font-size: 2rem; line-height: 1; font-weight: 600; color: #203249; font-variant-numeric: tabular-nums; }
    .big.alert { color: #b3261e; }
    .big.err { color: #b3261e; font-size: 1rem; font-weight: 600; }
    .what { font-size: 1rem; font-weight: 500; }
    .meta { color: #5f6368; margin-left: auto; font-size: 12px; white-space: nowrap; }
    .list { height: ${LIST_HEIGHT}px; overflow-y: auto; margin: 0 -4px; padding: 0 4px; }
    .row { display: flex; gap: 10px; align-items: center; padding: 7px 8px; margin-bottom: 6px; border-radius: 8px;
      background: #FCEEEE; border-left: 4px solid #b3261e; }
    .avatar { width: 32px; height: 32px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center;
      color: #fff; font-size: 12px; font-weight: 600; letter-spacing: .02em; }
    .who { flex: 1; min-width: 0; }
    .name { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; color: inherit; text-decoration: none; }
    a.name:hover { text-decoration: underline; }
    .detail { color: #5f6368; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .detail.what-happened { color: #8C1D18; font-weight: 600; }
    .empty { height: 100%; display: flex; flex-direction: column; gap: 6px; align-items: center; justify-content: center; text-align: center; color: #5f6368; }
    .empty svg { width: 40px; height: 40px; fill: #9aa0a6; }
    .empty.err svg { fill: #b3261e; }
    .foot { color: #5f6368; font-size: 12px; margin-top: 6px; height: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sk { background: linear-gradient(90deg, #EEF0F3 25%, #F6F7F9 50%, #EEF0F3 75%); background-size: 200% 100%;
      animation: shimmer 1.2s linear infinite; border-radius: 6px; }
    .avatar.sk { border-radius: 50%; }
    .yrow { align-items: center; justify-content: space-between; gap: 8px; }
    #notify[aria-pressed="true"] { color: #b3261e; }
    @keyframes shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
  `;
  // Material "verified_user" / "warning"
  const SAFE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5zm-2 16-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9z"/></svg>';
  const WARN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z"/></svg>';
  // Material "notifications_active" / "notifications_off"
  const BELL_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.58 4.08 6.15 2.65C3.75 4.48 2.17 7.3 2.03 10.5h2a8.44 8.44 0 0 1 3.55-6.42m12.39 6.42h2c-.15-3.2-1.73-6.02-4.12-7.85l-1.42 1.43a8.5 8.5 0 0 1 3.54 6.42M18 11c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2zm-6 11c.14 0 .27-.01.4-.04.65-.14 1.18-.58 1.44-1.18q.15-.36.15-.78h-4c.01 1.1.9 2 2.01 2"/></svg>';
  const BELL_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 18.69 7.84 6.14 5.27 3.49 4 4.76l2.8 2.8v.01c-.52.99-.8 2.16-.8 3.42v5l-2 2v1h13.73l2 2L21 19.72zM12 22c1.11 0 2-.89 2-2h-4c0 1.11.89 2 2 2m6-7.32V11c0-3.08-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68c-.15.03-.29.08-.42.12-.1.03-.2.07-.3.11h-.01c-.01 0-.01 0-.02.01-.23.09-.46.2-.68.31 0 0-.01 0-.01.01z"/></svg>';

  const fmtTime = (d) => d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "").toLowerCase();
  const fmtDay = (d) => d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function mount(host, { preview = false } = {}) {
    const { load, alerts, newNotifications, REFRESH_MINUTES } = globalThis.CompassSuspensions;
    const { CSS, ICONS } = globalThis.CompassTheme;
    const root = host.shadowRoot || host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${CSS}${globalThis.CompassYears.CSS}${CSS_EXTRA}</style>
      <div class="wrap widget">
        <header>
          <h1>Suspended on site</h1>
          ${preview ? "" : `<button id="notify" aria-pressed="false"></button><button id="refresh" title="Refresh now">${ICONS.refresh}</button>`}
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
    const setFoot = (text) => { $("foot").textContent = $("foot").title = text; }; // One line. The full text shows on hover.

    let lastLoaded = 0;
    let busy = false;
    let lastData = null; // from CompassSuspensions.load()

    // --- year-group or Compass group filter (the same filter as the other widgets, with its own selection) ---
    const YEARS_KEY = "suspensionsWidgetYears"; // array of year names; null = all; or a group selection (groups.js)
    const G = globalThis.CompassGroups;
    let years = null;
    const groupMembers = G.tracker(() => { if (lastData) render(); });
    const { sort: sortYears, label: yearsLabel } = globalThis.CompassYears;

    function yearOptions() {
      const set = new Set([...(lastData?.yearNames?.values() || [])].filter(Boolean));
      for (const s of lastData?.day?.students || []) if (s.yearLevelString) set.add(s.yearLevelString);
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

    // --- desktop notifications (opt-in, for this browser) ---
    // The background script shows them (src/toolbar/background.js). Each event notifies once a
    // day: NOTIFIED_KEY keeps the keys sent today, shared by every open Compass tab.
    const NOTIFY_KEY = "suspensionsNotify"; // true: send desktop notifications
    const NOTIFIED_KEY = "suspensionsNotified"; // { date, keys: [] }
    let notifyOn = false;
    let lastRows = [];
    function showNotify() {
      const b = $("notify");
      if (!b) return;
      b.setAttribute("aria-pressed", String(notifyOn));
      b.innerHTML = notifyOn ? BELL_ON : BELL_OFF;
      b.title = notifyOn ? "Desktop alerts are on. Click to turn them off." : "Turn on desktop alerts for suspended students on site";
    }
    function setNotify(on, save) {
      notifyOn = !!on;
      showNotify();
      if (save) { try { chrome.storage.local.set({ [NOTIFY_KEY]: notifyOn }); } catch (_) {} }
      if (notifyOn) notify(lastRows);
    }
    function notify(rows) {
      if (!notifyOn || preview || !rows.length) return;
      try {
        chrome.storage.local.get([NOTIFIED_KEY], (r) => {
          const today = new Date().toDateString();
          const saved = r?.[NOTIFIED_KEY]?.date === today ? r[NOTIFIED_KEY].keys : [];
          const fresh = newNotifications(rows, new Set(saved));
          if (!fresh.length) return;
          chrome.storage.local.set({ [NOTIFIED_KEY]: { date: today, keys: [...saved, ...fresh.map((n) => n.key)] } });
          for (const n of fresh) chrome.runtime.sendMessage({ type: "suspension-notify", ...n }).catch(() => {});
        });
      } catch (_) {} // the extension was reloaded: the page needs a reload too
    }
    if (!preview) {
      $("notify").onclick = () => setNotify(!notifyOn, true);
      showNotify();
      try {
        chrome.storage.local.get([NOTIFY_KEY], (r) => setNotify(r?.[NOTIFY_KEY] === true, false));
        const onNotify = (changes, area) => {
          if (!host.isConnected && !host.parentNode) { chrome.storage.onChanged.removeListener(onNotify); return; }
          if (area === "local" && NOTIFY_KEY in changes && changes[NOTIFY_KEY].newValue !== notifyOn) setNotify(changes[NOTIFY_KEY].newValue, false);
        };
        chrome.storage.onChanged.addListener(onNotify);
      } catch (_) {}
    }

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
      for (let i = 0; i < 3; i++) {
        const row = el("div", "row");
        row.style.background = "none";
        row.style.borderLeftColor = "#EEF0F3";
        const who = el("div", "who");
        who.append(Object.assign(el("div", "sk"), { style: `height:14px;width:${60 - i * 7}%;margin:2px 0 6px` }));
        who.append(Object.assign(el("div", "sk"), { style: `height:11px;width:${75 - i * 5}%` }));
        row.append(el("div", "avatar sk"), who);
        list.append(row);
      }
    }

    function message(big, what, text, { error = false, meta = fmtDay(new Date()) } = {}) {
      setSummary(big, what, meta, error ? "err" : "");
      const list = $("list");
      list.textContent = "";
      const box = el("div", "empty" + (error ? " err" : ""));
      box.innerHTML = error ? WARN : SAFE;
      box.append(el("div", null, text));
      list.append(box);
    }

    function renderRows(rows) {
      const list = $("list");
      list.textContent = "";
      for (const r of rows) {
        const row = el("div", "row");
        row.setAttribute("role", "alert");
        const av = el("div", "avatar", initials(r.name));
        av.style.background = "#b3261e";
        const who = el("div", "who");
        const name = el("a", "name", r.name);
        name.href = `/Records/User.aspx?userId=${encodeURIComponent(r.userId)}`;
        name.target = "_blank";
        name.title = "Open the student's profile";
        who.append(name);
        const happened = r.events.map((e) => e.text).join(" · ");
        who.append(Object.assign(el("div", "detail what-happened", happened), { title: happened }));
        const bits = [r.year, `suspended until ${fmtDay(r.until)}`].filter(Boolean);
        who.append(el("div", "detail", bits.join(" · ")));
        row.append(av, who);
        list.append(row);
      }
    }

    function render() {
      let users = null;
      if (G.isGroups(years)) {
        try { users = groupMembers.get(years); }
        catch (e) { message("", "Couldn't load the group", e.message || String(e), { error: true }); return; }
        if (!users) { skeleton(); return; } // render() runs again when the members arrive
      }
      const d = lastData;
      let rows = alerts(d.suspensions, d.day, d.arrivals, d.yearNames, d.now);
      const all = rows.length;
      if (users) rows = rows.filter((r) => users.has(Number(r.userId)));
      else if (Array.isArray(years)) { const keep = new Set(years); rows = rows.filter((r) => keep.has(r.year)); }
      if (N.on()) rows = rows.map((r) => ({ ...r, name: N.person(r.name) })); // test names
      lastRows = rows;
      notify(rows);
      const suspended = new Set(d.suspensions.map((s) => s.userId)).size;
      const meta = `${suspended} suspended today · ${fmtDay(d.now)}`;
      if (!rows.length) {
        const which = users ? ` for ${G.label(years)}`
          : years === null ? "" : ` for ${years.length ? yearsLabel(years) : "the selected year groups"}`;
        const others = all - rows.length ? ` · ${all - rows.length} ${users ? "not in the selected groups" : "in other year groups"}` : "";
        message("0", "on site", suspended ? `No suspended students on site${which}${others}` : "No suspensions today", { meta });
      } else {
        setSummary(String(rows.length), rows.length === 1 ? "suspended student on site" : "suspended students on site", meta, "alert");
        renderRows(rows);
      }
      const problems = d.problems.length ? ` · ${d.problems.join(" · ")}` : "";
      setFoot(`Updated ${fmtTime(d.now)} · ${footText().toLowerCase()}${problems}`);
    }

    // quiet: keep the current list on the screen while the widget loads (automatic refresh).
    async function refresh({ quiet = false } = {}) {
      if (busy) return;
      busy = true;
      if (!quiet || !lastData) skeleton();
      if (!lastLoaded) setFoot(footText());
      try {
        lastData = await load();
        groupMembers.reset(); // ask for the group members again (cached for a few minutes)
        render();
        showYears(); // The year list can have more years now.
      } catch (e) {
        if (quiet && lastData) {
          setFoot(`Couldn't refresh · trying again in ${REFRESH_MINUTES} min`);
          $("foot").title = e.message || String(e);
        } else {
          lastData = null;
          message("", "Couldn't load the suspensions", e.message || String(e), { error: true });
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

  return { mount };
})();

// Checks that the logged-in staff member can load the data that each homepage card needs.
// Some staff don't have access to every part of Compass. A card they can't load is left out
// of the layout editor's "Add Widget" menu, and a card that is already on their homepage
// shows a permissions message instead (homepage.js).
//
// Each check makes one or two small requests: the same calls the card makes, asking for as
// little as possible. The results are kept in the browser for each Compass user (so
// impersonation and a different login get their own results) for MAX_AGE_HOURS.
//
// What Compass sends when access is missing isn't confirmed yet, so this is a best guess:
// HTTP 403, `d.success === false`, or a GraphQL error about permission. Being logged out
// (a redirect or HTTP 401) and any other failure are errors, not "denied": the card's own
// error handling shows those.
globalThis.CompassAccess = (() => {
  const KEY = "widgetAccess"; // { "<Compass user id>": { "<check>": { result, at } } }
  const MAX_AGE_HOURS = 6;
  const MESSAGE = "It looks like your permissions have changed and you don't have the required access for this widget. Contact your line manager.";
  const PERMISSION = /permission|not authori[sz]ed|unauthori[sz]ed|access denied|forbidden/i;

  // { status, redirected, json } of one response -> "ok" | "denied" | "error".
  function classify({ status = 200, redirected = false, json = null } = {}) {
    if (redirected || status === 401) return "error";
    if (status === 403) return "denied";
    if (status < 200 || status >= 300 || json == null) return "error";
    if (Array.isArray(json.errors) && json.errors.length) {
      return json.errors.some((e) => PERMISSION.test(String(e?.message || ""))) ? "denied" : "error";
    }
    if (json.d && typeof json.d === "object" && json.d.success === false) return "denied";
    return "ok";
  }

  async function request(path, body) {
    let res;
    try {
      res = await fetch(path, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify(body),
      });
    } catch (_) { return { result: "error", json: null }; }
    let json = null;
    try { json = await res.json(); } catch (_) {}
    return { result: classify({ status: res.status, redirected: res.redirected, json }), json };
  }

  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };

  // check name -> async () => "ok" | "denied" | "error"
  const CHECKS = {
    // The student list and the half-day grid (for one student).
    attendance: async () => {
      const A = globalThis.CompassAttendance;
      const ids = await request("/Services/PeopleManagement.svc/GetUserIdsBySearchApiQuery?sessionstate=readonly", { query: A.USER_IDS_QUERY });
      if (ids.result !== "ok") return ids.result;
      if (!Array.isArray(ids.json?.d?.data)) return "error";
      const d = today(), monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
      const grid = await request("/graphql/", {
        operationName: "GetHalfDaySummaryGridLinesByWeekStart",
        variables: { weekStart: ymd(monday), gridGroupId: "", gridGroupType: "UNIFIEDGROUP", unifiedUserIds: ids.json.d.data.slice(0, 1) },
        query: A.GRID_QUERY,
      });
      return grid.result;
    },
    unmarked: async () => (await request("/Services/Attendance.svc/GetAllUnmarkedRolls?sessionstate=readonly",
      { unifiedUserIds: null, page: 1, start: 0, limit: 1, filter: "[]" })).result,
    movements: async () => (await request("/Services/Attendance.svc/GetArrivalsAndDepartures?sessionstate=readonly",
      { fromFilter: null, toFilter: null, typeFilter: null, filter: "[]", page: 1, start: 0, limit: 1 })).result,
    // The school's attendance notes (one Suspended note), then the half-day grid as for attendance.
    suspensions: async () => {
      const S = globalThis.CompassSuspensions;
      const notes = await request("/Services/Attendance.svc/GetParentApprovalsFiltered?sessionstate=readonly",
        S.notesBody(1, "Suspended", new Date(), 1, 1));
      return notes.result === "ok" ? CHECKS.attendance() : notes.result;
    },
    chronicle: async () => (await request("/Services/ChronicleV2.svc/GetAllEntriesThin?sessionstate=readonly", {
      filter: {
        createdByFilter: [], categoryFilter: [], templateFilter: [], ratingFilter: [], formGroupFilter: [],
        yearLevelFilter: [], houseFilter: [], campusFilter: [], rollFlagFilter: [],
        pointsStart: null, pointsFinish: null, entryIdFilter: null, showAppendedEntries: false, importedFilter: 1,
        entryCreatedStart: stamp(today()), entryCreatedFinish: stamp(new Date()), studentFilter: [], needsApprovalFilter: 3,
      },
      page: 1, start: 0, limit: 1,
      sort: JSON.stringify([{ property: "createdTimestamp", direction: "DESC" }]),
    })).result,
    relief: async () => {
      const from = today(), to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1, 0, 0, -1);
      return (await request(`/Services/Instance.svc/GetClassManagerLinesForClassChanges?_dc=${Date.now()}`, {
        startTime: from.toISOString(), finishTime: to.toISOString(),
        activityName: "", teacherId: null, runningStatus: 1, yearLevelId: null, page: 0, start: -1, limit: 1,
      })).result;
    },
    periods: async () => (await request("/Services/ReferenceData.svc/GetAllActivePeriodStructures?sessionstate=readonly",
      { year: new Date().getFullYear(), page: 1, start: 0, limit: 1 })).result,
  };

  // card id -> check name. Cards not listed (Weather) need no Compass access.
  const CARD_CHECKS = {
    "compass-attendance-widget": "attendance",
    "compass-day-attendance-widget": "attendance",
    "compass-trend-widget": "attendance",
    "compass-enrolment-widget": "attendance",
    "compass-absences-widget": "attendance",
    "compass-unmarked-widget": "unmarked",
    "compass-movements-widget": "movements",
    "compass-suspensions-widget": "suspensions",
    "compass-chronicle-widget": "chronicle",
    "compass-relief-widget": "relief",
    "compass-period-widget": "periods",
  };

  function currentUserId() {
    for (const s of document.scripts) {
      const m = /Compass\.organisationUserId\s*=\s*(\d+)/.exec(s.textContent || "");
      if (m) return m[1];
    }
    return "unknown";
  }

  let stored = {};
  const loaded = new Promise((resolve) => {
    try { chrome.storage.local.get([KEY], (r) => { stored = r?.[KEY] || {}; resolve(); }); }
    catch (_) { resolve(); }
  });
  const running = new Map(); // check name -> promise

  const fresh = (entry) => (entry && Date.now() - entry.at < MAX_AGE_HOURS * 3600 * 1000 ? entry.result : null);

  // The last result for a card ("ok" | "denied"), or null when it hasn't been checked yet.
  function known(cardId) {
    const name = CARD_CHECKS[cardId];
    if (!name) return "ok";
    return fresh(stored[currentUserId()]?.[name]);
  }

  // Checks a card's access (or gives the saved result). "error" results aren't saved, so a
  // short Compass outage doesn't hide a card.
  async function check(cardId) {
    const name = CARD_CHECKS[cardId];
    if (!name) return "ok";
    await loaded;
    const user = currentUserId();
    const hit = fresh(stored[user]?.[name]);
    if (hit) return hit;
    if (!running.has(name)) {
      running.set(name, CHECKS[name]().catch(() => "error").then((result) => {
        running.delete(name);
        if (result !== "error") {
          stored = { ...stored, [user]: { ...stored[user], [name]: { result, at: Date.now() } } };
          try { chrome.storage.local.set({ [KEY]: stored }); } catch (_) {}
        }
        return result;
      }));
    }
    return running.get(name);
  }

  // Shows the permissions message in a card's host (its shadow root, if the card made one).
  function showDenied(host) {
    const root = host.shadowRoot || host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = (globalThis.CompassTheme?.CSS || "") + ".denied { color: #b3261e; font-size: 14px; }";
    const box = document.createElement("div");
    box.className = "wrap widget denied";
    box.setAttribute("role", "alert");
    box.textContent = MESSAGE;
    root.replaceChildren(style, box);
  }

  return { classify, check, known, showDenied, MESSAGE, CARD_CHECKS };
})();

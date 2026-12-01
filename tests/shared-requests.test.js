// The requests that src/widgets/attendance/data.js shares between the widgets.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, mockFetch, msDate } = require("./load.js");
load("src/widgets/attendance/data.js");
const A = globalThis.CompassAttendance;

const grid = (lines) => ({ data: { currentOrganisation: { halfDaySummaryGridLinesByWeekStart: lines } } });
const count = (calls, part) => calls.filter((c) => c.url.includes(part)).length;

test("widgets that load at the same time share the student list and each grid week", async () => {
  const calls = mockFetch({
    GetUserIdsBySearchApiQuery: () => ({ d: { success: true, data: [1, 2] } }),
    "/graphql/": () => grid([{ userId: 1, isActive: true, yearLevelString: "Year 1", days: [] }]),
  });
  const now = new Date(2026, 9, 15, 10, 0);
  await Promise.all([A.loadTrend(now), A.loadRoster(now), A.loadRoster(now)]);
  assert.equal(count(calls, "GetUserIdsBySearchApiQuery"), 1);
  // This week (shared by all three) and last week (the trend only).
  assert.deepEqual(calls.filter((c) => c.url.includes("/graphql/")).map((c) => c.body.variables.weekStart).sort(), ["2026/10/05", "2026/10/12"]);
});

test("the grid with names is a different request from the grid without names", async () => {
  const calls = mockFetch({
    GetUserIdsBySearchApiQuery: () => ({ d: { success: true, data: [1] } }),
    "/graphql/": () => grid([]),
    GetAllUnmarkedRolls: () => ({ d: { total: 0, data: [] } }),
  });
  const now = new Date(2026, 9, 15, 10, 0);
  await Promise.all([A.loadRoster(now), A.loadAbsences(now)]);
  const queries = calls.filter((c) => c.url.includes("/graphql/") && c.body.variables.weekStart === "2026/10/12").map((c) => c.body.query.includes("reportName"));
  assert.deepEqual(queries.sort(), [false, true]);
});

test("a failed request isn't shared: the next call asks Compass again", async () => {
  let tries = 0;
  const calls = mockFetch({
    GetUserIdsBySearchApiQuery: () => (++tries === 1 ? { d: { success: false } } : { d: { success: true, data: [1] } }),
    "/graphql/": () => grid([]),
  });
  const now = new Date(2026, 9, 15, 10, 0);
  await assert.rejects(A.loadRoster(now), /student list/);
  assert.deepEqual(await A.loadRoster(now), []);
  assert.equal(count(calls, "GetUserIdsBySearchApiQuery"), 2);
});

test("unmarked rolls are opened once, and every caller gets the progress", async () => {
  const am = new Date(2026, 9, 15, 8, 45), pm = new Date(2026, 9, 15, 12, 30), end = new Date(2026, 9, 15, 15, 0);
  const calls = mockFetch({
    GetAllUnmarkedRolls: () => ({ d: { total: 1, data: [{ id: "7151020260045", start: msDate(am) }] } }),
    GetRollPackage: () => ({ d: { success: true, data: { start: am.toISOString(), rollData: [
      { uid: 11, userTimeLinePeriods: [{ name: "AM Roll", start: msDate(am), finish: msDate(pm) }, { name: "PM Roll", start: msDate(pm), finish: msDate(end) }] },
    ] } } }),
  });
  const now = new Date(2026, 9, 15, 10, 0);
  const seen = { a: [], b: [] };
  const [r1, r2] = await Promise.all([
    A.unmarkedStudents(now, (p) => seen.a.push(p.done)),
    A.unmarkedStudents(now, (p) => seen.b.push(p.done)),
  ]);
  assert.equal(r1, r2);
  assert.deepEqual([...r1.am], [11]);
  assert.equal(count(calls, "GetAllUnmarkedRolls"), 1);
  assert.equal(count(calls, "GetRollPackage"), 1);
  assert.deepEqual([seen.a.at(-1), seen.b.at(-1)], [1, 1]);
});

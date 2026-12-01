// The Unexplained absences widget's data in src/widgets/attendance/data.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, mockFetch, msDate } = require("./load.js");
load("src/widgets/attendance/data.js");
const A = globalThis.CompassAttendance;

// A grid line with names. days: { "2026/10/15": [amId, pmId] }; 470 = Not Marked.
function line(userId, year, name, lastName, days, extra = {}) {
  return {
    userId, isActive: true, yearLevelString: year, reportName: name, lastName, ...extra,
    days: Object.entries(days).map(([date, [am, pm]]) => ({
      date,
      amExtendedStatusIdRaw: am, amStatusPeriodCalcNotMarked: am === 470,
      pmExtendedStatusIdRaw: pm, pmStatusPeriodCalcNotMarked: pm === 470,
      amStatusExportIdentifier: { 510: "U", 501: "W", 630: "T" }[am] ?? "", amStatusName: { 510: "Unexplained Absence", 501: "Absent All Day", 630: "Truant" }[am] ?? "",
      pmStatusExportIdentifier: { 510: "U" }[pm] ?? "", pmStatusName: { 510: "Unexplained Absence" }[pm] ?? "",
    })),
  };
}
const THU = "2026/10/15";

test("absenceRows keeps only unapproved codes", () => {
  const lines = [
    line(1, "Year 1", "Cloud Strife", "Strife", { [THU]: [510, 480] }),         // Unexplained: listed
    line(2, "Year 1", "Tifa Lockhart", "Lockhart", { [THU]: [480, 480] }),      // Present
    line(3, "Year 2", "Barret Wallace", "Wallace", { [THU]: [590, 590] }),      // Notified as Sick: approved
    line(4, "Year 2", "Red XIII", "XIII", { [THU]: [520, 520] }),               // Excursion
    line(5, "Year 2", "Cid Highwind", "Highwind", { [THU]: [530, 530] }),       // Not required to attend
    line(6, "Year 2", "Vincent Valentine", "Valentine", { [THU]: [470, 470] }), // Not marked
    line(7, "Year 3", "Yuffie Kisaragi", "Kisaragi", { [THU]: [630, 480] }),    // Truant: listed
    line(8, "Year 3", "Cait Sith", "Sith", { [THU]: [510, 510] }, { isActive: false }), // left the school
    line(9, "Kindergarten", "Aerith Gainsborough", "Gainsborough", {}),         // no record (day off)
  ];
  const rows = A.absenceRows(lines, THU, "am");
  assert.deepEqual(rows.map((r) => [r.userId, r.code, r.statusName]), [[1, "U", "Unexplained Absence"], [7, "T", "Truant"]]);
  assert.deepEqual(A.absenceRows(lines, THU, "pm"), []);
});

test("absenceRows leaves out students in an unmarked roll", () => {
  const lines = [line(1, "Year 1", "Cloud Strife", "Strife", { [THU]: [510, 510] }), line(2, "Year 1", "Reno", "Reno", { [THU]: [501, 510] })];
  assert.deepEqual(A.absenceRows(lines, THU, "am", new Set([1])).map((r) => r.userId), [2]);
});

test("groupAbsences puts the year groups in school order and each one by surname", () => {
  const row = (userId, yearLevelString, name, lastName) => ({ userId, yearLevelString, name, lastName, code: "U", statusName: "" });
  const groups = A.groupAbsences([
    row(1, "Year 2", "Tifa Lockhart", "Lockhart"), row(2, "Kindergarten", "Elena", "Elena"),
    row(3, "Year 2", "Barret Wallace", "Wallace"), row(4, "Year 2", "Cloud Strife", "Strife"), row(5, "Pre-Primary", "Rude", "Rude"),
  ]);
  assert.deepEqual(groups.map((g) => [g.year, g.rows.map((r) => r.userId)]), [["Kindergarten", [2]], ["Pre-Primary", [5]], ["Year 2", [1, 4, 3]]]);
});

test("loadAbsences uses today's AM, with the names grid and the unmarked rolls", async () => {
  const am = new Date(2026, 9, 15, 8, 45), pm = new Date(2026, 9, 15, 12, 30), end = new Date(2026, 9, 15, 15, 0);
  const calls = mockFetch({
    GetUserIdsBySearchApiQuery: () => ({ d: { success: true, data: [1, 2, 3] } }),
    "/graphql/": () => ({ data: { currentOrganisation: { halfDaySummaryGridLinesByWeekStart: [
      line(1, "Year 1", "Cloud Strife", "Strife", { [THU]: [510, null] }),
      line(2, "Year 1", "Tifa Lockhart", "Lockhart", { [THU]: [480, null] }),
      line(3, "Year 4", "Barret Wallace", "Wallace", { [THU]: [510, null] }), // also in an unmarked roll
    ] } } }),
    GetAllUnmarkedRolls: () => ({ d: { total: 1, data: [{ id: "7151020260045", start: msDate(am) }] } }),
    GetRollPackage: () => ({ d: { success: true, data: { start: am.toISOString(), rollData: [
      { uid: 3, userTimeLinePeriods: [{ name: "AM Roll", start: msDate(am), finish: msDate(pm) }, { name: "PM Roll", start: msDate(pm), finish: msDate(end) }] },
    ] } } }),
  });
  const r = await A.loadAbsences(new Date(2026, 9, 15, 10, 0));
  assert.deepEqual([r.date, r.half], [THU, "am"]);
  assert.deepEqual(r.rows.map((x) => [x.userId, x.name]), [[1, "Cloud Strife"]]);
  assert.deepEqual(r.waiting, [{ userId: 3, yearLevelString: "Year 4" }]);
  assert.deepEqual(r.years, ["Year 1", "Year 4"]);
  assert.ok(calls.find((c) => c.url.includes("/graphql/")).body.query.includes("reportName"));
});

test("loadAbsences never shows an earlier day: before today's roll is marked, the list is empty", async () => {
  const WED = "2026/10/14";
  mockFetch({
    GetUserIdsBySearchApiQuery: () => ({ d: { success: true, data: [1, 2] } }),
    "/graphql/": () => ({ data: { currentOrganisation: { halfDaySummaryGridLinesByWeekStart: [
      line(1, "Year 1", "Cloud Strife", "Strife", { [WED]: [510, 510] }), // yesterday's absence
      line(2, "Year 1", "Tifa Lockhart", "Lockhart", { [WED]: [480, 480] }),
    ] } } }),
    GetAllUnmarkedRolls: () => ({ d: { total: 0, data: [] } }),
  });
  const r = await A.loadAbsences(new Date(2026, 9, 15, 7, 30)); // Thursday, before school
  assert.deepEqual([r.date, r.half, r.rows], [THU, "am", []]);
});

test("loadAbsences on a weekend gives an empty list for that day", async () => {
  mockFetch({
    GetUserIdsBySearchApiQuery: () => ({ d: { success: true, data: [1] } }),
    "/graphql/": () => ({ data: { currentOrganisation: { halfDaySummaryGridLinesByWeekStart: [
      line(1, "Year 1", "Cloud Strife", "Strife", { "2026/10/16": [510, 510] }), // Friday
    ] } } }),
    GetAllUnmarkedRolls: () => ({ d: { total: 0, data: [] } }),
  });
  const r = await A.loadAbsences(new Date(2026, 9, 17, 10, 0)); // Saturday
  assert.deepEqual([r.date, r.rows], ["2026/10/17", []]);
});

test("loadAbsences on a day with no school says so, with the day's name, and asks for nothing else", async (t) => {
  const P = globalThis.CompassPeriods;
  const real = P.compass;
  P.compass = async () => Object.assign([], { note: "Parent Teacher Day" });
  t.after(() => { P.compass = real; });
  const calls = mockFetch({});
  const r = await A.loadAbsences(new Date(2026, 9, 15, 10, 0));
  assert.deepEqual([r.date, r.rows, r.noSchool], [THU, [], { note: "Parent Teacher Day" }]);
  assert.equal(calls.length, 0);
});

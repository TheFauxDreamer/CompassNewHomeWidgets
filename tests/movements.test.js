// The Arrivals & Departures list in src/widgets/movements.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load.js");
load("src/widgets/movements.js");
const M = globalThis.CompassMovements;

test("displayName turns Compass's 'Last, First' around", () => {
  assert.equal(M.displayName("Strife, Cloud"), "Cloud Strife");
  assert.equal(M.displayName("Elena"), "Elena");
  assert.equal(M.displayName(""), "Unknown student");
});

test("reasonText removes the PA prefix and shortens automatic notes", () => {
  assert.equal(M.reasonText("PA: Appointment"), "Appointment");
  assert.equal(M.reasonText("Automatically added by the kiosk at Midgar Academy"), "Added automatically");
  assert.equal(M.reasonText(null), "");
});

test("parseDate reads ISO times and the older /Date()/ form", () => {
  assert.equal(M.parseDate("2026-10-15T01:30:00Z").toISOString(), "2026-10-15T01:30:00.000Z");
  assert.equal(M.parseDate(null, "/Date(1792027800000+0800)/").getTime(), 1792027800000);
  assert.equal(M.parseDate("nonsense", ""), null);
});

test("summarise keeps today's rows, newest first, and marks a student who came back", () => {
  const now = new Date(2026, 9, 15, 14, 0);
  const at = (h, m) => new Date(2026, 9, 15, h, m).toISOString();
  const years = new Map([[1, "Year 1"], [2, "Year 2"]]);
  const items = [
    { id: 1, uid: 11, n: "Strife, Cloud", ct: 2, t: at(10, 0), c: "PA: Dentist", yearLevelId: 1 },
    { id: 2, uid: 11, n: "Strife, Cloud", ct: 1, t: at(11, 30), c: "", yearLevelId: 1 },
    { id: 3, uid: 12, n: "Lockhart, Tifa", ct: 1, t: at(9, 5), minutesLate: 35, yearLevelId: 2 },
    { id: 4, uid: 13, n: "Wallace, Barret", ct: 1, t: new Date(2026, 9, 14, 9, 0).toISOString(), yearLevelId: 2 }, // yesterday
    { id: 5, uid: 14, n: "Reno", ct: 3, t: at(9, 0), yearLevelId: 2 },                                               // other type
  ];
  const r = M.summarise(items, years, now);
  assert.deepEqual(r.rows.map((x) => x.id), [2, 1, 3]);
  assert.deepEqual([r.arrivals, r.departures], [2, 1]);
  assert.equal(r.rows.find((x) => x.id === 1).returned, true);
  assert.equal(r.rows.find((x) => x.id === 3).minutesLate, 35);
  assert.equal(r.rows.find((x) => x.id === 1).reason, "Dentist");

  const y2 = M.summarise(items, years, now, ["Year 2"]);
  assert.deepEqual([y2.rows.map((x) => x.id), y2.filteredOut], [[3], 2]);
  const group = M.summarise(items, years, now, null, new Set([11]));
  assert.deepEqual(group.rows.map((x) => x.id), [2, 1]);
});

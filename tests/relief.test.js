// The Relief list in src/widgets/relief.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load.js");
load("src/widgets/relief.js");
const R = globalThis.CompassRelief;

test("nextSchoolDay skips the weekend", () => {
  assert.equal(R.nextSchoolDay(new Date(2026, 9, 15, 10)).toDateString(), new Date(2026, 9, 16).toDateString()); // Thu -> Fri
  assert.equal(R.nextSchoolDay(new Date(2026, 9, 16, 10)).toDateString(), new Date(2026, 9, 19).toDateString()); // Fri -> Mon
  assert.equal(R.nextSchoolDay(new Date(2026, 9, 17, 10)).toDateString(), new Date(2026, 9, 19).toDateString()); // Sat -> Mon
});

test("keyOf uses the staff code, or the name without one", () => {
  assert.equal(R.keyOf({ code: "cstrife", name: "Cloud Strife" }), "cstrife");
  assert.equal(R.keyOf({ code: "", name: "Cloud Strife" }), "Cloud Strife");
});

test("summarise keeps classes with a teacher away, earliest first, with the relief teachers' names", () => {
  const at = (h) => new Date(2026, 9, 15, h, 0).toISOString();
  const items = [
    { id: 1, s: at(11), f: at(12), n: "Sector 7", p: "3", ls: [{ l: "Seventh Heaven" }], teachers: [{ t: "<s>cstrife</s>&nbsp; bwallace" }] },
    { id: 2, s: at(9), f: at(10), n: "Mako Reactor 1", p: "1", teachers: [{ t: "<s>(tlockhart) Tifa LOCKHART</s>" }] }, // no relief yet
    { id: 3, s: at(10), f: at(11), n: "Wutai", p: "2", teachers: [{ t: "chighwind" }] },                                // no one away: left out
  ];
  const staff = new Map([["bwallace", "Barret Wallace"]]);
  const r = R.summarise(items, new Date(2026, 9, 15, 8), staff);
  assert.deepEqual(r.classes.map((c) => c.id), [2, 1]);
  assert.deepEqual(r.classes[1].away, [{ code: "cstrife", name: "cstrife" }]);
  assert.deepEqual(r.classes[1].relief, [{ code: "bwallace", name: "Barret Wallace" }]);
  assert.equal(r.classes[1].room, "Seventh Heaven");
  assert.deepEqual(r.classes[0].away, [{ code: "tlockhart", name: "Tifa LOCKHART" }]);
  assert.deepEqual([r.away, r.relief, r.uncovered], [2, 1, 1]);
});

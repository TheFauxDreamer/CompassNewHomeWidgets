// The Recent Chronicle list in src/widgets/chronicle.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load.js");
load("src/widgets/chronicle.js");
const C = globalThis.CompassChronicle;

test("studentNames splits the attendee list and drops the usernames", () => {
  assert.deepEqual(C.studentNames("Yuffie Kisaragi (YUFFIE.KISARAGI), Cait Sith (CAIT.SITH)"), ["Yuffie Kisaragi", "Cait Sith"]);
  assert.deepEqual(C.studentNames("Red XIII (RED.XIII)"), ["Red XIII"]);
  assert.deepEqual(C.studentNames(""), []);
});

test("summarise sorts newest first, counts the types and filters by type", () => {
  const at = (h) => new Date(2026, 9, 15, h, 0).toISOString();
  const items = [
    { id: 1, attendeeNames: "Cloud Strife (CLOUD.STRIFE)", templateName: "Positive behaviour", creatorName: "Tifa Lockhart", createdTimestamp: at(9) },
    { id: 2, attendeeNames: "Barret Wallace (BARRET.WALLACE), Red XIII (RED.XIII)", templateName: "Uniform", userNameCreated: "Cid Highwind", createdTimestamp: at(11) },
    { id: 3, attendeeNames: "Elena (ELENA)", templateName: "Positive behaviour", createdTimestamp: at(10), occurredTimestamp: at(8) },
    { id: 4, attendeeNames: "Reno (RENO)", templateName: "Uniform", createdTimestamp: null }, // no time: left out
  ];
  const r = C.summarise(items, new Date(2026, 9, 15, 12, 0));
  assert.deepEqual(r.rows.map((x) => x.id), [2, 3, 1]);
  assert.deepEqual([...r.typeCounts], [["Positive behaviour", 2], ["Uniform", 1]]);
  assert.deepEqual(r.rows[0].students, ["Barret Wallace", "Red XIII"]);
  assert.equal(r.rows[0].by, "Cid Highwind");
  assert.equal(r.rows[1].occurred.getHours(), 8);

  const only = C.summarise(items, new Date(), ["Uniform"]);
  assert.deepEqual([only.rows.map((x) => x.id), only.otherTypes], [[2], 2]);
});

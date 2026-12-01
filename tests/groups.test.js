// The Custom Group selections in src/shared/groups.js.
const test = require("node:test");
const assert = require("node:assert/strict");
require("./load.js");
const G = globalThis.CompassGroups;

test("validSelection keeps year lists and group selections, and makes anything else null", () => {
  assert.deepEqual(G.validSelection(["Year 1", "Year 2"]), ["Year 1", "Year 2"]);
  assert.deepEqual(G.validSelection({ kind: "groups", ids: [7, "8"], names: { 7: "AVALANCHE" } }),
    { kind: "groups", ids: ["7", "8"], names: { 7: "AVALANCHE" } });
  assert.equal(G.validSelection({ kind: "groups", ids: [] }), null);
  assert.equal(G.validSelection({ kind: "other" }), null);
  assert.equal(G.validSelection("Year 1"), null);
  assert.equal(G.validSelection(undefined), null);
});

test("isGroups and label", () => {
  const sel = { kind: "groups", ids: ["7", "8"], names: { 7: "AVALANCHE", 8: "Turks" } };
  assert.equal(G.isGroups(sel), true);
  assert.equal(G.isGroups(["Year 1"]), false);
  assert.equal(G.isGroups(null), false);
  assert.equal(G.label(sel), "AVALANCHE, Turks");
  assert.equal(G.label({ kind: "groups", ids: ["9"] }), "Unknown group");
});

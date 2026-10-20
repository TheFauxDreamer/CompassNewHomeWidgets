// The access checks in src/shared/access.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, mockFetch } = require("./load.js");
load("src/widgets/attendance/data.js", "src/shared/access.js");
const X = globalThis.CompassAccess;
globalThis.document ||= { scripts: [] };

test("classify: no access is a 403, success false or a GraphQL permission error", () => {
  assert.equal(X.classify({ status: 403 }), "denied");
  assert.equal(X.classify({ json: { d: { success: false } } }), "denied");
  assert.equal(X.classify({ json: { errors: [{ message: "You are not authorized to access this field" }] } }), "denied");
});

test("classify: being logged out and other failures are errors, not denied", () => {
  assert.equal(X.classify({ status: 401 }), "error");
  assert.equal(X.classify({ redirected: true, json: {} }), "error");
  assert.equal(X.classify({ status: 500 }), "error");
  assert.equal(X.classify({ json: null }), "error");
  assert.equal(X.classify({ json: { errors: [{ message: "Something broke" }] } }), "error");
});

test("classify: a normal answer is ok", () => {
  assert.equal(X.classify({ json: { d: { data: [], total: 0 } } }), "ok");
  assert.equal(X.classify({ json: { d: [] } }), "ok");
});

test("check: a card with no Compass data (Weather) is always ok", async () => {
  assert.equal(await X.check("compass-weather-widget"), "ok");
  assert.equal(X.known("compass-weather-widget"), "ok");
});

test("check: a denied card is remembered, and an error isn't", async () => {
  mockFetch({ GetAllUnmarkedRolls: () => ({ d: { success: false } }), GetArrivalsAndDepartures: () => null });
  assert.equal(await X.check("compass-unmarked-widget"), "denied");
  assert.equal(X.known("compass-unmarked-widget"), "denied");
  assert.equal(await X.check("compass-movements-widget"), "error");
  assert.equal(X.known("compass-movements-widget"), null);
});

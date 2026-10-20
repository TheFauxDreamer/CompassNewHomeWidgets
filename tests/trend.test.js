// The state average lines of the Attendance Trend widget in src/widgets/trend.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load.js");
load("src/widgets/trend.js");
const T = globalThis.CompassTrendUI;
const labels = (years) => T.averagesFor(years.map((y) => ({ yearLevelString: y }))).map((a) => a.label);

test("the state averages follow the year groups of the students", () => {
  assert.deepEqual(labels(["Kindy", "Pre-Primary", "Year 1", "Year 6"]), ["Years 1–6"]);
  assert.deepEqual(labels(["Year 7", "Yr 10"]), ["Years 7–10"]);
  assert.deepEqual(labels(["Year 6", "Year 7"]), ["Years 1–6", "Years 7–10"]);
  assert.deepEqual(labels(["Kindy", "Year 11", "Year 12", ""]), []);
});

test("the state averages are 89.1% for Years 1–6 and 82.6% for Years 7–10", () => {
  assert.deepEqual(T.STATE_AVERAGES.map((a) => [a.from, a.to, a.value]), [[1, 6, 0.891], [7, 10, 0.826]]);
});

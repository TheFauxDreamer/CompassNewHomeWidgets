// The weather station choice in src/widgets/weather.js. The XML parsing needs the browser's
// DOMParser, so it isn't tested here.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load.js");
load("src/widgets/weather.js");
const W = globalThis.CompassWeather;

const station = (wmo, name, lat, lon, hasTemp = true, district = "WA_PW009") => ({ wmo, name, lat, lon, hasTemp, district });
const LIST = [
  station("1", "Midgar", -31.95, 115.86),
  station("2", "Junon", -32.06, 115.75),
  station("3", "Kalm Jetty", -31.0, 116.0, false, "WA_PW010"), // wind only
  station("4", "Kalm Airport", -31.05, 116.05, true, "WA_PW010"),
  station("5", "Nibelheim", -28.0, 114.6, true, "WA_PW011"),
];

test("nearest picks the closest station that measures the temperature", () => {
  assert.equal(W.nearest(LIST, [-32.05, 115.74]).wmo, "2");
  assert.equal(W.nearest(LIST, [-31.0, 116.0]).wmo, "4"); // the jetty is closer, but has no temperature
  assert.equal(W.nearest([station("3", "Kalm Jetty", -31, 116, false)], [-31, 116]), null);
});

test("pickStation: the chosen station, then a station named like the town, then the district's", () => {
  assert.equal(W.pickStation(LIST, { name: "Midgar", district: "WA_PW009" }, "5", null).wmo, "5");
  assert.equal(W.pickStation(LIST, { name: "Junon", district: "WA_PW009" }, null, null).wmo, "2");
  assert.equal(W.pickStation(LIST, { name: "Kalm", district: "WA_PW010" }, null, null).wmo, "4"); // "Kalm Jetty" has no temperature
  assert.equal(W.pickStation(LIST, { name: "Cosmo Canyon", district: "WA_PW011" }, null, null).wmo, "5");
  assert.equal(W.pickStation(LIST, { name: "Icicle Inn", district: "WA_PW999" }, null, null), null);
});

test("pickStation uses the nearest station to a Perth area", () => {
  assert.equal(W.pickStation(LIST, { name: "Perth", district: "WA_PW009" }, null, { name: "Fremantle" }).wmo, "2");
});

// The Suspended on site widget in src/widgets/suspensions.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { load, mockFetch, msDate } = require("./load.js");
load("src/widgets/movements.js", "src/widgets/suspensions.js");
const S = globalThis.CompassSuspensions;

const NOW = new Date(2026, 9, 22, 13, 0); // Thu 22 Oct 2026, 1pm
const at = (d, h, m = 0) => new Date(2026, 9, d, h, m);
const note = (id, uid, name, start, finish, extra = {}) => ({
  id, studentUserId: String(uid), studentName: name, studentYearLevelId: 5, reason: "Suspended",
  start: msDate(start), finish: msDate(finish), startString: start.toISOString(), finishString: finish.toISOString(),
  deletedDate: null, deletedDateString: null, approvalStatus: 2, ...extra,
});
const AM = { name: "AM", start: at(22, 8, 30), finish: at(22, 12, 0) };
const PM = { name: "PM", start: at(22, 12, 0), finish: at(22, 15, 0) };
const mark = (name, category) => ({ id: 0, name, code: "", category });
const PRESENT = mark("Present", "present");
const day = (students, periods = [AM, PM]) => ({ periods, students });
const years = new Map([[5, "Year 5"]]);

test("activeToday keeps the notes that cover part of today, once each", () => {
  const notes = [
    note(1, 7, "Strife, Cloud", at(22, 0), at(23, 0)),
    note(2, 8, "Lockhart, Tifa", at(19, 0), at(24, 0)), // several days
    note(3, 9, "Wallace, Barret", at(20, 0), at(22, 0)), // ended at midnight
    note(4, 10, "Kisaragi, Yuffie", at(23, 0), at(24, 0)), // tomorrow
    note(5, 11, "Highwind, Cid", at(22, 0), at(23, 0), { deletedDate: msDate(at(21, 9)) }),
    note(6, 12, "Valentine, Vincent", at(22, 0), at(23, 0), { approvalStatus: 3 }), // not approved
    note(1, 7, "Strife, Cloud", at(22, 0), at(23, 0)), // the same note from the other list
  ];
  const active = S.activeToday(notes, NOW);
  assert.deepEqual(active.map((s) => [s.id, s.userId, s.name]), [[1, 7, "Cloud Strife"], [2, 8, "Tifa Lockhart"]]);
});

test("alerts flags a present or educational mark, and a sign-in, inside the suspension", () => {
  const sus = S.activeToday([
    note(1, 7, "Strife, Cloud", at(22, 0), at(23, 0)),
    note(2, 8, "Lockhart, Tifa", at(19, 0), at(24, 0)),
    note(3, 9, "Wallace, Barret", at(22, 0), at(23, 0)),
    note(4, 10, "Kisaragi, Yuffie", at(22, 0), at(23, 0)),
  ], NOW);
  const d = day([
    { userId: 7, yearLevelString: "Year 5", statuses: [PRESENT, mark("Suspended", "approved")] },
    { userId: 8, yearLevelString: "Year 3", statuses: [mark("Educational Activity", "offsite"), null] },
    { userId: 9, yearLevelString: "Year 5", statuses: [mark("Suspended", "approved"), mark("Suspended", "approved")] },
    { userId: 10, yearLevelString: "Year 5", statuses: [mark("Suspended", "approved"), null] },
  ]);
  const arrivals = [
    { uid: 10, ct: 1, t: at(22, 8, 47).toISOString() },
    { uid: 9, ct: 2, t: at(22, 10, 0).toISOString() }, // a departure is not a sign-in
  ];
  const rows = S.alerts(sus, d, arrivals, years, NOW);
  assert.deepEqual(rows.map((r) => [r.name, r.year, r.events.map((e) => e.text)]), [
    ["Tifa Lockhart", "Year 3", ["Educational Activity (AM)"]],
    ["Cloud Strife", "Year 5", ["Present (AM)"]],
    ["Yuffie Kisaragi", "Year 5", ["Signed in 8:47am"]],
  ]);
  assert.deepEqual(rows[0].until, at(24, 0));
});

test("alerts ignores marks and sign-ins outside the suspension's hours", () => {
  const sus = S.activeToday([note(1, 7, "Strife, Cloud", at(22, 12, 0), at(23, 0))], NOW); // from noon
  const d = day([{ userId: 7, yearLevelString: "Year 5", statuses: [PRESENT, mark("Suspended", "approved")] }]);
  const rows = S.alerts(sus, d, [{ uid: 7, ct: 1, t: at(22, 8, 40).toISOString() }], years, NOW);
  assert.deepEqual(rows, []);
});

test("alerts works with a day of periods, and without the rolls", () => {
  const P = (name, h) => ({ name, start: at(22, h), finish: at(22, h + 1) });
  const sus = S.activeToday([note(1, 7, "Strife, Cloud", at(22, 0), at(23, 0))], NOW);
  const d = day([{ userId: 7, yearLevelString: "Year 5", statuses: [mark("Suspended", "approved"), null, mark("Late Unexplained", "present")] }],
    [P("P1", 9), P("P2", 10), P("P3", 11)]);
  assert.deepEqual(S.alerts(sus, d, [], years, NOW)[0].events.map((e) => e.text), ["Late Unexplained (P3)"]);
  // No rolls (they failed to load): the sign-in still flags, with the year from the note.
  const rows = S.alerts(sus, null, [{ uid: 7, ct: 1, timestamp: msDate(at(22, 9, 5)) }], years, NOW);
  assert.deepEqual(rows.map((r) => [r.year, r.events.map((e) => e.text)]), [["Year 5", ["Signed in 9:05am"]]]);
});

test("fetchNotes asks for the Suspended notes of both lists and pages to the total", async () => {
  const calls = mockFetch({
    GetNotesForStaffApprovingStudents: () => ({ d: [{ id: 560, shortName: "Reasonable" }, { id: 570, shortName: "Susp" }] }),
    GetParentApprovalsFiltered: (body) => {
      if (body.authorisationMode === 2) return { d: { data: [], total: 0 } };
      const all = Array.from({ length: 150 }, (_, i) => note(i + 1, 100 + i, "Strife, Cloud", at(22, 0), at(23, 0)));
      return { d: { data: all.slice(body.start, body.start + body.limit), total: all.length } };
    },
  });
  const items = await S.fetchNotes(NOW);
  assert.equal(items.length, 150);
  const notes = calls.filter((c) => c.url.includes("GetParentApprovalsFiltered"));
  assert.deepEqual(notes.map((c) => [c.body.authorisationMode, c.body.page, c.body.start]), [[1, 1, 0], [1, 2, 100], [2, 1, 0]]);
  const filter = JSON.parse(notes[0].body.filter);
  assert.deepEqual(filter, [
    { property: "start", value: "2026-07-24T00:00:00", type: ">=" },
    { property: "finish", value: "2027-01-21T00:00:00", type: "<=" },
    { property: "reason", value: "Susp" },
  ]);
  assert.equal(notes[0].body.userId, 0);
});

test("newNotifications gives one notification for each event not yet sent today", () => {
  const rows = [{ userId: 7, name: "Cloud Strife", year: "Year 5", until: at(24, 0),
    events: [{ at: at(22, 8, 30), text: "Present (AM)" }, { at: at(22, 8, 47), text: "Signed in 8:47am" }] }];
  const first = S.newNotifications(rows, new Set(), NOW);
  assert.deepEqual(first.map((n) => n.message), [
    "Cloud Strife (Year 5): Present (AM). Suspended until Sat, 24 Oct.",
    "Cloud Strife (Year 5): Signed in 8:47am. Suspended until Sat, 24 Oct.",
  ]);
  assert.deepEqual(S.newNotifications(rows, new Set([first[0].key]), NOW).map((n) => n.key), [first[1].key]);
  // The same event tomorrow is a new one.
  assert.equal(S.newNotifications(rows, new Set(first.map((n) => n.key)), at(23, 9)).length, 2);
});

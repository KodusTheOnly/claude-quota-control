// The first day of the week Windows uses (week-start.js), in JavaScript's numbers: 0 Sunday to 6 Saturday
const test = require("node:test");
const assert = require("node:assert/strict");
const { firstDayFromReg, firstDayFromLocale } = require("../week-start.js");

const reg = (v) => `\r\nHKEY_CURRENT_USER\\Control Panel\\International\r\n    iFirstDayOfWeek    REG_SZ    ${v}\r\n\r\n`;

test("Windows' first day of the week, from the registry", () => {
  assert.equal(firstDayFromReg(reg(6)), 0, "6 is Sunday");
  assert.equal(firstDayFromReg(reg(0)), 1, "0 is Monday");
  assert.equal(firstDayFromReg(reg(5)), 6, "5 is Saturday");
  assert.equal(firstDayFromReg(reg(7)), null, "not a day");
  assert.equal(firstDayFromReg(reg("")), null, "empty");
  assert.equal(firstDayFromReg("ERROR: The system was unable to find the specified registry key or value."), null);
  assert.equal(firstDayFromReg(""), null);
  assert.equal(firstDayFromReg(undefined), null);
});

test("a region's own first day of the week, when Windows says nothing", () => {
  assert.equal(firstDayFromLocale("pt-BR"), 0, "Brazil: Sunday");
  assert.equal(firstDayFromLocale("en-US"), 0, "United States: Sunday");
  assert.equal(firstDayFromLocale("en-GB"), 1, "United Kingdom: Monday");
  assert.equal(firstDayFromLocale("ar-EG"), 6, "Egypt: Saturday");
  assert.equal(firstDayFromLocale("not a locale!"), null);
  assert.equal(firstDayFromLocale(undefined), null);
  assert.equal(firstDayFromLocale(""), null);
});

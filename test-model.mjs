import assert from "node:assert/strict";
import * as M from "./model.js";
assert.equal(M.addMonths("2027-01-31", 1), "2027-02-28");
assert.equal(M.addMonths("2028-01-31", 1), "2028-02-29");
assert.equal(M.addMonths("2026-12-31", 2), "2027-02-28");
assert.equal(
  M.deadline({ opened: "2027-01-01", months: 6, expiry: "2027-05-01" }),
  "2027-05-01",
);
assert.equal(
  M.deadline({ opened: "2027-01-01", months: 6, expiry: "2028-12-31" }),
  "2027-07-01",
);
assert.equal(
  M.deadline({ opened: "", months: 6, expiry: "2028-12-31" }),
  "2028-12-31",
);
assert.equal(M.deadline({ opened: "", months: 6, expiry: "" }), "");
assert.equal(M.urgency({ expiry: "2027-01-01" }, "2027-01-02"), "expired");
assert.equal(M.urgency({ expiry: "2027-01-08" }, "2027-01-01"), "urgent");
assert.equal(M.urgency({ expiry: "2027-01-31" }, "2027-01-01"), "soon");
assert.equal(M.urgency({ expiry: "2027-02-01" }, "2027-01-01"), "normal");
assert.equal(M.urgency({ expiry: "" }, "2027-01-01"), "unknown");
const a = {
  kind: "clothes",
  id: "a",
  name: "コート",
  brand: "A",
  size: "M",
  qty: 2,
  price: 20000,
  labels: ["winter"],
  purchase: "2026-12-01",
};
const b = {
  kind: "cosme",
  id: "b",
  name: "美容液",
  brand: "B",
  labels: ["skin"],
  units: [
    {
      purchase: "2026-12-01",
      price: 1500,
      opened: "2026-12-01",
      months: 6,
      expiry: "2028-01-01",
    },
    {
      purchase: "2026-10-01",
      price: 2000,
      opened: "",
      months: 6,
      expiry: "2028-02-01",
    },
    {
      purchase: "2026-10-01",
      price: "",
      opened: "",
      months: 6,
      expiry: "2028-02-01",
    },
  ],
};
const t = M.totals([a, b]);
assert.deepEqual(
  [t.clothes, t.cosme, t.opened, t.unopened, t.clothesCost, t.cosmeCost],
  [2, 3, 1, 2, 40000, 3500],
);
assert.equal(
  M.filtered([a, b], "clothes", { label: "winter", size: "M", q: "コート" })
    .length,
  1,
);
assert.equal(M.filtered([a, b], "clothes", { size: "L" }).length, 0);
assert.equal(
  M.filtered([a, b], "cosme", {
    status: "unopened",
    from: "2026-10-01",
    to: "2026-10-31",
  }).length,
  1,
);
assert.equal(M.filtered([a, b], "cosme", { from: "2027-01-01" }).length, 0);
assert.equal(
  M.filtered([a, { ...a, id: "c", qty: 3 }], "clothes", {
    sort: "qty",
    dir: "asc",
  })[0].id,
  "a",
);
assert.equal(
  M.filtered([a, { ...a, id: "c", qty: 3 }], "clothes", {
    sort: "qty",
    dir: "desc",
  })[0].id,
  "c",
);
assert.equal(M.totals([]).cosme, 0);
console.log(
  "PASS: 19 assertions (month-end/leap-year, deadlines, statuses, totals, search, filters and sorting)",
);

const c = { ...a, id: "c", color: "ブラック" },
  d = { ...a, id: "d", color: "ホワイト" },
  e = { ...a, id: "e", color: "  ブラック  " };
const samples = [a, b, c, d, e];
assert.equal(M.clothingColors(samples).length, 2);
assert.equal(
  M.filtered(samples, "clothes", { colors: ["ブラック"] }).length,
  2,
);
assert.equal(
  M.filtered(samples, "clothes", { colors: ["ブラック", "ホワイト"] }).length,
  3,
);
assert.equal(M.filtered(samples, "clothes", { colors: [""] })[0].id, "a");
assert.equal(M.filtered(samples, "clothes", { colors: [] }).length, 4);
assert.equal(
  M.filtered(samples, "clothes", { colors: ["ブラック"], size: "L" }).length,
  0,
);
assert.equal(
  M.filtered(samples, "clothes", {
    colors: ["ブラック"],
    label: "winter",
    q: "コート",
  }).length,
  2,
);
assert.equal(M.filtered(samples, "cosme", { colors: ["ブラック"] }).length, 1);
assert.equal(
  M.filtered(samples, "clothes", { sort: "color", dir: "asc" }).at(-1).id,
  "a",
);
assert.equal(
  M.filtered(samples, "clothes", { sort: "color", dir: "desc" }).at(-1).id,
  "a",
);
console.log("PASS: 10 additional color assertions");

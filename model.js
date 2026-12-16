export const themes = {
  pair: "ピンク＆ブルー",
  green: "グリーン",
  black: "ブラック",
  red: "レッド",
  yellow: "イエロー",
};
export const colors = {
  rose: ["ピンク", "#eab4ca"],
  serenity: ["ブルー", "#acc5ed"],
  green: ["グリーン", "#a3dcb5"],
  black: ["ブラック", "#333745"],
  red: ["レッド", "#bc475b"],
  yellow: ["イエロー", "#f8df80"],
};
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  Date.now().toString(36) + Math.random().toString(36).slice(2);
export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const dayNumber = (s) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? Date.parse(s + "T00:00:00Z") / 86400000
    : NaN;
export function addMonths(date, n) {
  if (!date || !Number.isInteger(Number(n)) || Number(n) < 1) return "";
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(y, m - 1 + Number(n), 1);
  target.setDate(
    Math.min(
      d,
      new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate(),
    ),
  );
  return localDate(target);
}
export function deadline(u) {
  const after = u.opened && u.months ? addMonths(u.opened, u.months) : "";
  return [u.expiry, after].filter(Boolean).sort()[0] || "";
}
export function daysLeft(u, today = localDate()) {
  const n = dayNumber(deadline(u)) - dayNumber(today);
  return Number.isFinite(n) ? n : null;
}
export function urgency(u, today = localDate()) {
  const n = daysLeft(u, today);
  return n === null
    ? "unknown"
    : n < 0
      ? "expired"
      : n <= 7
        ? "urgent"
        : n <= 30
          ? "soon"
          : "normal";
}
export const count = (p) =>
  p.kind === "cosme" ? p.units.length : Number(p.qty) || 0;
export const cost = (p) =>
  p.kind === "cosme"
    ? p.units.reduce((s, u) => s + (Number(u.price) || 0), 0)
    : count(p) * (Number(p.price) || 0);
export const opened = (p) => p.units.filter((u) => !!u.opened).length;
export const firstDeadline = (p) =>
  p.kind === "cosme"
    ? p.units.map(deadline).filter(Boolean).sort()[0] || ""
    : "";
export const recentPurchase = (p) =>
  p.kind === "cosme"
    ? p.units
        .map((u) => u.purchase)
        .filter(Boolean)
        .sort()
        .at(-1) || ""
    : p.purchase || "";
export const yen = (n) => `¥${Number(n).toLocaleString("ja-JP")}`;
export const defaults = () => ({
  theme: "pair",
  dark: "system",
  sectionThemes: { clothes: "inherit", cosme: "inherit" },
  labelColor: "rose",
  views: { clothes: "grid", cosme: "grid" },
  labels: [],
});
export function totals(products) {
  const a = products.filter((p) => p.kind === "clothes"),
    b = products.filter((p) => p.kind === "cosme"),
    units = b.flatMap((p) =>
      p.units.map((u) => ({
        ...u,
        productId: p.id,
        name: p.name,
        brand: p.brand,
      })),
    );
  return {
    clothes: a.reduce((s, p) => s + count(p), 0),
    cosme: units.length,
    opened: units.filter((u) => u.opened).length,
    unopened: units.filter((u) => !u.opened).length,
    near: units.filter((u) => ["soon", "urgent"].includes(urgency(u))).length,
    expired: units.filter((u) => urgency(u) === "expired").length,
    clothesCost: a.reduce((s, p) => s + cost(p), 0),
    cosmeCost: b.reduce((s, p) => s + cost(p), 0),
    units,
  };
}
export const colorValue = (p) => String(p.color ?? "").trim();
export const clothingColors = (products) =>
  [
    ...new Set(
      products
        .filter((p) => p.kind === "clothes")
        .map(colorValue)
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b, "ja"));
export function filtered(products, kind, f) {
  const q = (f.q || "").trim().toLocaleLowerCase();
  const matches = products.filter(
    (p) =>
      p.kind === kind &&
      (!q ||
        [
          p.name,
          p.brand,
          p.color,
          p.size,
          p.memo,
          p.store,
          ...(p.units || []).map((u) => u.store),
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(q)) &&
      (!f.label || p.labels.includes(f.label)) &&
      (!f.size || p.size === f.size) &&
      (!Array.isArray(f.colors) ||
        !f.colors.length ||
        kind !== "clothes" ||
        f.colors.includes(colorValue(p))) &&
      (!f.status ||
        (f.status === "opened" && p.units.some((u) => u.opened)) ||
        (f.status === "unopened" && p.units.some((u) => !u.opened)) ||
        (f.status === "near" &&
          p.units.some((u) => ["urgent", "soon"].includes(urgency(u)))) ||
        (f.status === "expired" &&
          p.units.some((u) => urgency(u) === "expired"))) &&
      ((!f.from && !f.to) ||
        (kind === "cosme" ? p.units.map((u) => u.purchase) : [p.purchase]).some(
          (d) => d && (!f.from || d >= f.from) && (!f.to || d <= f.to),
        )),
  );
  const key = (p) =>
    ({
      name: p.name,
      brand: p.brand,
      color: colorValue(p),
      qty: count(p),
      price: cost(p),
      purchase: recentPurchase(p),
      expiry: firstDeadline(p),
      updated: p.updated || 0,
    })[f.sort || "updated"];
  return matches.sort((a, b) => {
    const x = key(a),
      y = key(b);
    if (x === "" || y === "") return x === "" ? (y === "" ? 0 : 1) : -1;
    return (
      (typeof x === "number"
        ? x - y
        : String(x).localeCompare(String(y), "ja")) * (f.dir === "asc" ? 1 : -1)
    );
  });
}

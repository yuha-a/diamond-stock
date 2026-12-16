import * as M from "./model.js?v=105";
import * as DB from "./storage.js?v=104";
import * as Cloud from "./cloud.js?v=104";
const $ = (id) => document.getElementById(id),
  main = $("main"),
  dialog = $("dialog"),
  dc = $("dialogContent");
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const safePhoto = (v) =>
  typeof v === "string" &&
  /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v)
    ? v
    : "";
const kindNames = { clothes: "クローゼット", cosme: "コスメ" },
  pages = { home: "ホーム", ...kindNames, settings: "設定" };
let account = "local",
  user = null,
  cloudReady = false,
  cloudError = "",
  syncing = false,
  ready = false,
  authSettled = false,
  page = "home",
  state,
  toastTimer,
  photoDraft = "",
  photoBusy = false,
  filter = { clothes: {}, cosme: {} };
const emptyState = () => ({
  products: {},
  settings: M.defaults(),
  revs: {},
  pending: {},
});
const products = () => Object.values(state.products),
  settings = () => state.settings;
const btn = (text, action, extra = "", cls = "secondary") =>
  `<button type="button" class="${cls}" data-action="${action}" ${extra}>${text}</button>`;
const attr = (key, v) => `data-${key}="${esc(v)}"`;
const opts = (obj, val) =>
  Object.entries(obj)
    .map(
      ([k, v]) =>
        `<option value="${esc(k)}" ${k === val ? "selected" : ""}>${esc(v)}</option>`,
    )
    .join("");
const field = (label, html, wide = false) =>
  `<label class="field ${wide ? "wide" : ""} ${html.includes('type="date"') ? "date-field wide" : ""}"><span>${label}</span>${html}</label>`;
const input = (name, value = "", type = "text", extra = "") =>
  `<input name="${name}" type="${type}" value="${esc(value)}" ${extra}>`;
const select = (name, obj, val, extra = "") =>
  `<select name="${name}" ${extra}>${opts(obj, val)}</select>`;
const icon = {
  home: '<path d="M3 10 12 3l9 7v10H5V10m5 10v-7h4v7"/>',
  clothes: '<path d="m8 4 4 2 4-2 5 4-3 4-2-1v9H8v-9l-2 1-3-4z"/>',
  cosme:
    '<rect x="7" y="8" width="10" height="13" rx="2"/><path d="M9 8V4h6v4M9 15h6"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="m9 3-1 3-3 1-2 4 2 2v4l4 2 2 2 4-2 2-3 3-1 1-4-3-2-1-4-4-2z"/>',
};
function toast(t) {
  $("toast").textContent = t;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 3800);
}
function show(html) {
  dc.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function close() {
  if (dialog.open) dialog.close();
}
function title(t, sub = "") {
  return `<div class="heading"><div><h2>${esc(t)}</h2>${sub ? `<p class="muted">${esc(sub)}</p>` : ""}</div>${btn("×", "close", "", "close")}</div>`;
}
function applyTheme() {
  const s = settings(),
    theme = s.sectionThemes?.[page];
  document.documentElement.dataset.theme =
    theme && theme !== "inherit" ? theme : s.theme;
  document.documentElement.dataset.dark = String(
    s.dark === "dark" ||
      (s.dark === "system" &&
        matchMedia("(prefers-color-scheme: dark)").matches),
  );
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(
    document.documentElement,
  )
    .getPropertyValue("--bg")
    .trim();
}
function status() {
  if (!ready) return;
  $("syncStatus").textContent = syncing
    ? "同期中…"
    : user
      ? Object.keys(state.pending).length
        ? "未同期あり"
        : cloudError
          ? "同期要確認"
          : "同期済み"
      : account !== "local"
        ? "オフライン"
        : cloudReady
          ? "ログイン"
          : Cloud.configured()
            ? "接続確認"
            : "端末保存";
}
function render() {
  if (!ready) return;
  applyTheme();
  status();
  $("nav").innerHTML = Object.entries(pages)
    .map(
      ([k, n]) =>
        `<button data-action="nav" ${attr("page", k)} class="${page === k ? "active" : ""}" aria-current="${page === k ? "page" : "false"}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon[k]}</svg>${n}</button>`,
    )
    .join("");
  main.innerHTML =
    page === "home"
      ? home()
      : page === "settings"
        ? settingsPage()
        : catalog(page);
}
async function switchAccount(key) {
  close();
  account = key;
  state = (await DB.load(key)) || emptyState();
  state.settings = { ...M.defaults(), ...state.settings };
  ready = true;
  render();
}
async function change(id, value) {
  if (syncing) {
    toast("同期中です。完了後に操作してください。");
    return false;
  }
  const before = structuredClone(state);
  if (id === "settings") state.settings = value;
  else if (value === null) delete state.products[id];
  else state.products[id] = value;
  if (account !== "local") {
    state.pending[id] = {
      value,
      base: state.pending[id]?.base ?? state.revs[id] ?? "",
      op: M.uid(),
    };
  }
  try {
    await DB.store(account, state);
    render();
    return true;
  } catch (e) {
    state = before;
    toast("端末への保存に失敗しました。空き容量を確認してください。");
    return false;
  }
}
function changeSettings(patch) {
  return change("settings", { ...settings(), ...patch });
}
function saveProduct(p) {
  p.updated = Date.now();
  return change(p.id, p);
}
function chip(id) {
  const l = settings().labels.find((l) => l.id === id);
  if (!l) return "";
  const c = M.colors[l.color] || M.colors.rose;
  return `<span class="chip ${esc(l.color)}" style="background:${c[1]}">${esc(l.name)}</span>`;
}
function labelChoices(kind, selected = []) {
  return (
    settings()
      .labels.filter((l) => l.kind === kind)
      .map((l) => {
        const c = M.colors[l.color] || M.colors.rose;
        return `<label class="chip ${esc(l.color)}" style="background:${c[1]}"><input type="checkbox" name="labels" value="${esc(l.id)}" ${selected.includes(l.id) ? "checked" : ""}>${esc(l.name)}</label>`;
      })
      .join("") ||
    '<span class="muted">設定画面からラベルを追加できます。</span>'
  );
}
function deadlineTag(u) {
  const n = M.daysLeft(u),
    d = M.deadline(u),
    status = M.urgency(u);
  return `<span class="deadline ${status}">${!d ? "期限未設定" : `${esc(d)} · ${n < 0 ? `超過 ${-n}日` : n === 0 ? "本日" : `残り ${n}日`}`}</span>`;
}
const photo = (p, cls = "photo") =>
  safePhoto(p.photo)
    ? `<img class="${cls}" src="${p.photo}" alt="${esc(p.name)}" loading="lazy">`
    : `<div class="${cls}">写真なし</div>`;
const metric = (label, v, action, extra = "") =>
  `<button class="metric" data-action="${action}" ${extra}><span>${label}</span><b>${v}</b></button>`;
function home() {
  const t = M.totals(products()),
    due = t.units
      .filter((u) => M.deadline(u))
      .sort((a, b) => M.deadline(a).localeCompare(M.deadline(b)))
      .slice(0, 8);
  return `<div class="card hero"><small style="color:#45465a">MY STOCK / OVERVIEW</small><h2>持ち物を、もっと身近に。</h2><p>今あるものを知って、買いすぎを防ごう。</p><div class="metrics">${metric("服の所有数", `${t.clothes} 着`, "quick", attr("kind", "clothes"))}${metric("化粧品の所有数", `${t.cosme} 個`, "quick", attr("kind", "cosme"))}${metric("開封済み", `${t.opened} 個`, "quick", attr("kind", "cosme") + " " + attr("status", "opened"))}${metric("未開封ストック", `${t.unopened} 個`, "quick", attr("kind", "cosme") + " " + attr("status", "unopened"))}${metric("期限まで30日以内", `${t.near} 個`, "quick", attr("kind", "cosme") + " " + attr("status", "near"))}${metric("期限超過", `${t.expired} 個`, "quick", attr("kind", "cosme") + " " + attr("status", "expired"))}</div></div><div class="card"><h3>現在所有している商品の購入総額</h3><div class="metrics">${metric("クローゼット", M.yen(t.clothesCost), "quick", attr("kind", "clothes"))}${metric("コスメ", M.yen(t.cosmeCost), "quick", attr("kind", "cosme"))}</div><p class="muted" style="margin-top:8px">未入力の金額は集計対象外です。</p></div><div class="card"><div class="heading"><h3>優先消費リスト</h3>${btn("期限順で見る", "quick", attr("kind", "cosme") + " " + attr("sort", "expiry"), "linkbtn")}</div>${due.length ? due.map((u) => `<div class="line row"><div class="grow"><b>${esc(u.name)}</b><p class="muted">${u.opened ? "開封済み" : "未開封"} ${esc(u.brand)}</p>${deadlineTag(u)}</div>${btn("詳細", "detail", attr("id", u.productId))}</div>`).join("") : '<p class="muted">期限が登録された化粧品がありません。</p>'}</div>${[
    "clothes",
    "cosme",
  ]
    .map((k) => {
      const list = products().filter((p) => p.kind === k),
        labels = settings().labels.filter((l) => l.kind === k),
        brands = [...new Set(list.map((p) => p.brand).filter(Boolean))];
      return `<div class="card"><h3>${kindNames[k]} · 所有数の内訳</h3><p class="muted subhead">ラベル別（複数ラベルは重複集計）</p>${labels.map((l) => `<div class="statrow"><span>${chip(l.id)}</span><b>${list.filter((p) => p.labels.includes(l.id)).reduce((s, p) => s + M.count(p), 0)}</b></div>`).join("") || '<p class="muted">ラベルなし</p>'}<p class="muted subhead">ブランド別</p>${brands.map((b) => `<div class="statrow"><span>${esc(b)}</span><b>${list.filter((p) => p.brand === b).reduce((s, p) => s + M.count(p), 0)}</b></div>`).join("") || '<p class="muted">ブランドなし</p>'}</div>`;
    })
    .join("")}`;
}
function colorFilters(list, selected = []) {
  const choices = [
    ...new Set([...M.clothingColors(list), ...selected.filter(Boolean)]),
    "",
  ];
  return `<fieldset class="wide color-filters"><legend>カラー（複数選択可）</legend><div class="color-options">${choices.map((c) => `<label><input type="checkbox" data-color-filter value="${esc(c)}" ${selected.includes(c) ? "checked" : ""}>${esc(c || "未設定")}</label>`).join("")}</div><p class="muted">選択なし：すべてのカラー</p></fieldset>`;
}
function colorSuggestions() {
  const choices = M.clothingColors(products());
  return `<datalist id="clothingColors">${choices.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist><div class="color-options">${choices.map((c) => `<button type="button" class="secondary" data-color-suggestion="${esc(c)}">${esc(c)}</button>`).join("")}</div>`;
}
function catalog(kind) {
  const f = filter[kind],
    list = products().filter((p) => p.kind === kind),
    labels = Object.fromEntries(
      settings()
        .labels.filter((l) => l.kind === kind)
        .map((l) => [l.id, l.name]),
    ),
    sizes = Object.fromEntries(
      [...new Set(list.map((p) => p.size).filter(Boolean))].map((s) => [s, s]),
    );
  return `<div class="heading"><div><h2>${kindNames[kind]}</h2><p class="muted">${list.length} 商品 / ${list.reduce((s, p) => s + M.count(p), 0)} ${kind === "clothes" ? "着" : "個"}</p></div>${btn("＋ 商品登録", "new", attr("kind", kind), "primary")}</div><div class="card"><div class="filters"><div class="wide"><input id="query" aria-label="商品検索" placeholder="商品名・ブランド・カラー・購入店舗で検索" value="${esc(f.q || "")}"></div>${field("ラベル", select("label", { "": "すべて", ...labels }, f.label || "", "data-filter"))}${kind === "clothes" ? field("サイズ", select("size", { "": "すべて", ...sizes }, f.size || "", "data-filter")) : field("在庫・期限", select("status", { "": "すべて", opened: "開封済み", unopened: "未開封あり", near: "期限30日以内", expired: "期限超過" }, f.status || "", "data-filter"))}${kind === "clothes" ? colorFilters(list, f.colors) : ""}${field("購入日（開始）", input("from", f.from || "", "date", "data-filter"))}${field("購入日（終了）", input("to", f.to || "", "date", "data-filter"))}${field("並び替え", select("sort", { updated: "更新日", name: "商品名", brand: "ブランド", purchase: "購入日", qty: "所有数", price: "購入総額", ...(kind === "cosme" ? { expiry: "消費推奨期限" } : { color: "カラー" }) }, f.sort || "updated", "data-filter"))}${field("表示順", select("dir", { desc: "降順", asc: "昇順" }, f.dir || "desc", "data-filter"))}</div><div class="row between" style="margin-top:9px">${btn("条件クリア", "clearFilter", "", "linkbtn")}${btn("ラベル管理", "labels", attr("kind", kind), "linkbtn")}</div></div><div class="toolbar"><span class="muted" id="resultCount"></span><div class="seg">${["grid", "list"].map((v) => btn(v === "grid" ? "グリッド" : "リスト", "view", attr("view", v), settings().views[kind] === v ? "active" : "")).join("")}</div></div><div id="itemResults" class="items ${settings().views[kind] === "list" ? "list" : ""}">${itemResults(kind)}</div>`;
}
function itemResults(kind) {
  const list = M.filtered(products(), kind, filter[kind]);
  queueMicrotask(() => {
    if ($("resultCount")) $("resultCount").textContent = `${list.length} 商品`;
  });
  return list.length
    ? list
        .map(
          (p) =>
            `<button class="card item" data-action="detail" ${attr("id", p.id)}>${photo(p)}<div class="itembody"><p class="muted">${esc(p.brand || "ブランド未設定")}</p><h3>${esc(p.name)}</h3><p class="muted">${esc(p.color || "")}${p.size ? " / " + esc(p.size) : ""}${p.kind === "cosme" && p.volume ? (p.color ? " / " : "") + esc(p.volume) : ""}</p><div class="chips">${p.labels.map(chip).join("")}</div><div class="stockline">${kind === "clothes" ? `${M.count(p)} 着` : `${M.count(p)} 個 · 未開封 ${M.count(p) - M.opened(p)}`}</div>${kind === "cosme" && M.firstDeadline(p) ? deadlineTag(p.units.filter((u) => M.deadline(u)).sort((a, b) => M.deadline(a).localeCompare(M.deadline(b)))[0]) : ""}</div></button>`,
        )
        .join("")
    : `<div class="empty wide">該当する商品はありません。<br>商品登録から持ち物を追加しましょう。</div>`;
}
function detail(id) {
  const p = state.products[id];
  if (!p) return;
  const kv = (a, b) => `<div><small>${a}</small>${esc(b || "—")}</div>`;
  show(
    `${title(p.name, p.brand)}${photo(p, "detailphoto")}<div class="chips subhead">${p.labels.map(chip).join("")}</div><div class="kv">${kv(p.kind === "clothes" ? "カラー" : "色番号・種類", p.color)}${p.kind === "cosme" ? kv("内容量", p.volume) : ""}${kv("所有数", M.count(p) + " " + (p.kind === "clothes" ? "着" : "個"))}${p.kind === "clothes" ? kv("サイズ", p.size) + kv("購入日", p.purchase) + kv("購入店舗", p.store) + kv("購入金額（1着）", p.price === "" ? "" : M.yen(p.price)) : kv("開封済み", M.opened(p) + " 個") + kv("未開封", M.count(p) - M.opened(p) + " 個")}${kv("購入総額", M.yen(M.cost(p)))}${kv("メモ", p.memo)}</div>${p.kind === "cosme" ? `<div class="heading"><h3>個体別在庫</h3>${btn("＋ 在庫追加", "addUnit", attr("id", id), "primary")}</div>${p.units.map((u, i) => `<div class="stockrow"><div class="row"><b>${i + 1}個目 · ${u.opened ? "開封済み" : "未開封"}</b>${deadlineTag(u)}</div><div class="kv">${kv("購入日", u.purchase)}${kv("購入店舗", u.store)}${kv("購入金額", u.price === "" ? "" : M.yen(u.price))}${kv("開封日", u.opened)}${kv("未開封期限", u.expiry)}${kv("開封後推奨期間", u.months ? u.months + " カ月" : "")}</div><div class="actions">${!u.opened ? btn("今日開封", "openUnit", attr("id", id) + " " + attr("unit", u.id)) : ""}${btn("編集", "editUnit", attr("id", id) + " " + attr("unit", u.id))}${btn("使い切り・削除", "deleteUnit", attr("id", id) + " " + attr("unit", u.id), "danger")}</div></div>`).join("")}` : ""}<div class="actions">${btn("商品情報を編集", "edit", attr("id", id), "primary")}${btn("商品を削除", "delete", attr("id", id), "danger")}</div>`,
  );
}
function unitFields(u = {}) {
  return `${field("購入日", input("purchase", u.purchase ?? M.localDate(), "date"))}${field("購入店舗", input("store", u.store || "", "text", 'maxlength="120"'))}${field("購入金額（1個・円）", input("price", u.price ?? "", "number", 'min="0" max="100000000" step="1"'))}${field("開封日（未開封は空欄）", input("opened", u.opened || "", "date", `max="${M.localDate()}"`))}${field("未開封時の消費推奨期限", input("expiry", u.expiry || "", "date"))}${field("開封後の推奨期間（カ月）", input("months", u.months || "", "number", 'min="1" max="120" step="1"'))}<div class="wide notice" id="deadlinePreview">消費推奨期限：未設定</div>`;
}
function productForm(kind, id = "") {
  const p = state.products[id] || {
    kind,
    name: "",
    brand: "",
    photo: "",
    color: "",
    memo: "",
    labels: [],
    qty: 1,
    purchase: M.localDate(),
    price: "",
    store: "",
    size: "",
  };
  photoDraft = p.photo || "";
  photoBusy = false;
  show(
    `${title(id ? "商品情報を編集" : "新しい商品を登録", kindNames[kind])}<form id="productForm" ${attr("kind", kind)} ${attr("id", id)}><div class="photoarea row"><div id="photoPreview">${safePhoto(photoDraft) ? `<img class="preview" src="${photoDraft}">` : '<span class="muted">写真なし</span>'}</div><div class="grow">${field("写真（1枚）", '<input type="file" id="photoFile" accept="image/*">')}${btn("写真を外す", "removePhoto", "", "linkbtn")}</div></div><div class="fields">${field("商品名（必須）", input("name", p.name, "text", 'required maxlength="120"'), true)}${field("ブランド", input("brand", p.brand, "text", 'maxlength="120"'))}${field(kind === "clothes" ? "カラー" : "色番号・種類", input("color", p.color, "text", kind === "clothes" ? 'maxlength="80" list="clothingColors"' : 'maxlength="80" placeholder="例：しっとり、21N、シカ"') + (kind === "clothes" ? colorSuggestions() : ""))}${kind === "cosme" ? field("内容量", input("volume", p.volume || "", "text", 'maxlength="60" placeholder="例：150ml、30g"')) : ""}${kind === "clothes" ? field("サイズ", input("size", p.size, "text", 'maxlength="60"')) + field("所有個数", input("qty", p.qty, "number", 'required min="1" max="9999" step="1"')) + field("購入日", input("purchase", p.purchase, "date")) + field("購入店舗", input("store", p.store, "text", 'maxlength="120"')) + field("購入金額（1着・円）", input("price", p.price, "number", 'min="0" max="100000000" step="1"')) : !id ? `<div class="wide"><h3>最初の在庫</h3><p class="muted">同じ購入・期限情報の個数をまとめて登録できます。</p></div>${field("個数", input("qty", 1, "number", 'required min="1" max="99" step="1"'))}${unitFields()}` : ""}<div class="wide"><div class="row between"><h3>ラベル</h3>${btn("＋ 新規ラベル", "inlineLabel", "", "linkbtn")}</div><div id="labelChecks" class="chips">${labelChoices(kind, p.labels)}</div></div>${field("メモ", `<textarea name="memo" maxlength="2000">${esc(p.memo)}</textarea>`, true)}</div><div id="duplicateHint"></div><div class="actions"><button type="submit" class="primary">保存する</button>${btn("キャンセル", id ? "detail" : "close", attr("id", id))}</div></form>`,
  );
  updateDeadline();
}
function unitForm(id, unitId = "") {
  const p = state.products[id],
    u = p.units.find((u) => u.id === unitId);
  show(
    `${title(u ? "在庫情報を編集" : "在庫を追加", p.name)}<form id="unitForm" ${attr("id", id)} ${attr("unit", unitId)}><div class="fields">${!u ? field("追加個数", input("qty", 1, "number", 'required min="1" max="99" step="1"')) : ""}${unitFields(u)}</div><div class="actions"><button class="primary" type="submit">保存する</button>${btn("キャンセル", "detail", attr("id", id))}</div></form>`,
  );
  updateDeadline();
}
function getUnit(f, id = M.uid()) {
  return {
    id,
    purchase: String(f.get("purchase") || ""),
    store: String(f.get("store") || "").trim(),
    price: f.get("price") === "" ? "" : Number(f.get("price")),
    opened: String(f.get("opened") || ""),
    expiry: String(f.get("expiry") || ""),
    months: f.get("months") ? Number(f.get("months")) : 0,
  };
}
function updateDeadline() {
  const el = $("deadlinePreview"),
    form = $("productForm") || $("unitForm");
  if (el && form) {
    const u = getUnit(new FormData(form));
    el.innerHTML = "消費推奨期限：" + deadlineTag(u);
  }
}
function duplicateHint() {
  const f = $("productForm");
  if (!f || f.dataset.id) return;
  const n = f.elements.name.value.trim().toLowerCase(),
    b = f.elements.brand.value.trim().toLowerCase(),
    matches = n
      ? products().filter(
          (p) =>
            p.kind === f.dataset.kind &&
            p.name.toLowerCase() === n &&
            (!b || p.brand.toLowerCase() === b),
        )
      : [];
  $("duplicateHint").innerHTML = matches.length
    ? `<div class="notice">同名の商品が登録済みです。${matches.map((p) => `<div class="row between"><span>${esc(p.name)}（${M.count(p)}個）</span>${btn("既存商品を見る", "duplicateDetail", attr("id", p.id), "linkbtn")}</div>`).join("")}</div>`
    : "";
}
function settingsPage() {
  const s = settings(),
    themeOptions = { inherit: "全体設定に合わせる", ...M.themes };
  return `<h2>設定</h2><div class="card"><h3>アカウント・同期</h3><p class="muted subhead">${user ? esc(user.email) : account !== "local" ? "ログイン済み端末のオフラインデータ" : Cloud.configured() ? "ログインするとクラウドに同期できます。" : "Firebase設定不足：" + Cloud.missingConfig().join("、")}</p>${cloudError ? `<p class="notice">${esc(cloudError)}</p>` : ""}<div class="actions">${user ? btn("今すぐ同期", "sync", "", "primary") + btn("ログアウト", "logout") : account !== "local" ? btn("再接続", "reload", "", "primary") + btn("端末データから退出", "offlineLogout") : btn("Googleでログイン", "login", "", "primary") + (!cloudReady ? btn("接続を再確認", "reload") : "")}</div>${account !== "local" ? `<p class="muted">未同期：${Object.keys(state.pending).length} 件</p>` : ""}${state.conflict ? `<div class="notice">競合したデータ：${esc(state.conflict === "settings" ? "設定" : state.products[state.conflict]?.name || "削除した商品")}<div class="actions">${btn("端末の変更を採用", "resolveLocal")}${btn("クラウドを採用", "resolveCloud")}</div><p>選択したデータで置き換えます。先にバックアップすることを推奨します。</p></div>` : ""}</div><div class="card"><h3>カラー設定</h3><div class="fields">${field("背景・アプリテーマ", select("theme", M.themes, s.theme, "data-setting"))}${field("表示モード", select("dark", { system: "端末設定に合わせる", light: "ライト", dark: "ダーク" }, s.dark, "data-setting"))}${field("クローゼットのテーマ", select("clothes", themeOptions, s.sectionThemes.clothes, "data-section"))}${field("コスメのテーマ", select("cosme", themeOptions, s.sectionThemes.cosme, "data-section"))}${field("新規ラベルの標準色", select("labelColor", Object.fromEntries(Object.entries(M.colors).map(([k, v]) => [k, v[0]])), s.labelColor, "data-setting"), true)}</div><div class="swatches">${Object.entries(
    M.colors,
  )
    .map(
      ([k, v]) =>
        `<button class="swatch ${s.labelColor === k ? "active" : ""}" style="background:${v[1]}" aria-label="${v[0]}" data-action="labelDefault" ${attr("color", k)}></button>`,
    )
    .join(
      "",
    )}</div><p class="muted subhead">ブラックはダーク配色です。ほかの背景色は表示モードを切り替えられます。</p></div><div class="card"><h3>ラベル管理</h3><div class="actions">${btn("服のラベル", "labels", attr("kind", "clothes"))}${btn("コスメのラベル", "labels", attr("kind", "cosme"))}</div></div><div class="card"><h3>バックアップ</h3><p class="muted">写真と設定を含め、JSONとして保存します。復元は同じIDの商品を上書きし、ほかの商品は維持します。</p><div class="actions">${btn("書き出し", "export")}${btn("読み込み", "import")}</div><input type="file" id="backupFile" accept=".json,application/json" hidden></div><p class="muted" style="text-align:center;margin:22px">diamond-stock v1.0.5</p>`;
}
function labelManager(kind) {
  show(
    `${title(kindNames[kind] + "のラベル管理")}<div id="labelsList">${
      settings()
        .labels.filter((l) => l.kind === kind)
        .map(
          (l) =>
            `<form class="line labelrow" data-label-edit ${attr("id", l.id)}><input name="name" value="${esc(l.name)}" required maxlength="40" aria-label="ラベル名">${select("color", Object.fromEntries(Object.entries(M.colors).map(([k, v]) => [k, v[0]])), l.color, 'aria-label="ラベル色"')}<div>${btn("削除", "deleteLabel", attr("id", l.id), "danger")}<button type="submit" class="secondary">保存</button></div></form>`,
        )
        .join("") || '<p class="muted">ラベルが登録されていません。</p>'
    }</div><form id="labelForm" ${attr("kind", kind)}><h3 class="subhead">新しいラベル</h3><div class="fields">${field("ラベル名", input("name", "", "text", 'required maxlength="40"'))}${field("カラー", select("color", Object.fromEntries(Object.entries(M.colors).map(([k, v]) => [k, v[0]])), settings().labelColor))}</div><button class="primary" type="submit">追加する</button></form>`,
  );
}
async function addLabel(kind, name, color) {
  name = name.trim();
  if (
    !name ||
    settings().labels.some((l) => l.kind === kind && l.name === name)
  ) {
    toast("空欄または重複するラベル名です。");
    return null;
  }
  const l = { id: M.uid(), kind, name, color };
  return (await changeSettings({ labels: [...settings().labels, l] }))
    ? l
    : null;
}
async function compress(file) {
  if (!file.type.startsWith("image/"))
    throw Error("画像ファイルを選択してください");
  const url = URL.createObjectURL(file);
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const scale = Math.min(
      1,
      900 / Math.max(im.naturalWidth, im.naturalHeight),
    );
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(im.naturalWidth * scale));
    c.height = Math.max(1, Math.round(im.naturalHeight * scale));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    let quality = 0.78,
      data = c.toDataURL("image/jpeg", quality);
    while (data.length > 350000 && quality > 0.25) {
      quality -= 0.1;
      data = c.toDataURL("image/jpeg", quality);
    }
    if (data.length > 400000) throw Error("写真が大きすぎます");
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}
function validDate(s) {
  return (
    s === "" ||
    (/^\d{4}-\d{2}-\d{2}$/.test(s) &&
      Number.isFinite(M.dayNumber(s)) &&
      new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s)
  );
}
function validUnit(u) {
  return (
    u &&
    typeof u.id === "string" &&
    validDate(u.purchase) &&
    validDate(u.opened) &&
    validDate(u.expiry) &&
    Number.isInteger(u.months) &&
    u.months >= 0 &&
    u.months <= 120 &&
    (u.price === "" || (Number.isInteger(u.price) && u.price >= 0)) &&
    typeof u.store === "string"
  );
}
function validateProduct(p) {
  return (
    p &&
    typeof p.id === "string" &&
    /^[A-Za-z0-9-]{1,100}$/.test(p.id) &&
    !["settings", "constructor", "prototype"].includes(p.id) &&
    ["clothes", "cosme"].includes(p.kind) &&
    typeof p.name === "string" &&
    p.name.trim() &&
    ["brand", "color", "memo", "photo"].every(
      (k) => typeof p[k] === "string",
    ) &&
    (p.volume === undefined ||
      (typeof p.volume === "string" && p.volume.length <= 60)) &&
    (!p.photo || (safePhoto(p.photo) && p.photo.length <= 400000)) &&
    Array.isArray(p.labels) &&
    p.labels.every((x) => typeof x === "string") &&
    (p.kind === "clothes"
      ? Number.isInteger(p.qty) &&
        p.qty > 0 &&
        p.qty <= 9999 &&
        validDate(p.purchase) &&
        typeof p.store === "string" &&
        typeof p.size === "string" &&
        (p.price === "" || (Number.isInteger(p.price) && p.price >= 0))
      : Array.isArray(p.units) &&
        p.units.length > 0 &&
        p.units.length <= 1000 &&
        p.units.every(validUnit) &&
        new Set(p.units.map((u) => u.id)).size === p.units.length) &&
    JSON.stringify(p).length < 850000
  );
}
function validateSettings(s) {
  return (
    s &&
    Object.hasOwn(M.themes, s.theme) &&
    ["system", "light", "dark"].includes(s.dark) &&
    Object.hasOwn(M.colors, s.labelColor) &&
    ["clothes", "cosme"].every(
      (k) =>
        ["grid", "list"].includes(s.views?.[k]) &&
        (s.sectionThemes?.[k] === "inherit" ||
          Object.hasOwn(M.themes, s.sectionThemes?.[k])),
    ) &&
    Array.isArray(s.labels) &&
    s.labels.every(
      (l) =>
        typeof l.id === "string" &&
        ["clothes", "cosme"].includes(l.kind) &&
        typeof l.name === "string" &&
        l.name.trim() &&
        Object.hasOwn(M.colors, l.color),
    )
  );
}
async function synchronize() {
  if (!user || syncing || !ready) return;
  if (!navigator.onLine) {
    toast("オフラインです。端末に保存されています。");
    return;
  }
  syncing = true;
  cloudError = "";
  status();
  const key = account;
  try {
    for (const [id, op] of Object.entries(state.pending)) {
      try {
        state.revs[id] = await Cloud.push(key, id, op);
      } catch (e) {
        if (e.message.includes("競合")) {
          state.conflict = id;
          await DB.store(key, state);
        }
        throw e;
      }
      delete state.pending[id];
      if (state.conflict === id) delete state.conflict;
      await DB.store(key, state);
    }
    const remote = await Cloud.pull(key);
    const next = emptyState();
    for (const [id, d] of Object.entries(remote)) {
      next.revs[id] = d.rev;
      if (d.deleted) continue;
      if (id === "settings") {
        if (!validateSettings(d.payload))
          throw Error("クラウド設定の形式が不正です。");
        next.settings = d.payload;
      } else {
        if (!validateProduct(d.payload) || d.payload.id !== id)
          throw Error("クラウド商品データの形式が不正です。");
        next.products[id] = d.payload;
      }
    } // Preserve unsynced defaults only if no settings exist anywhere.
    if (!remote.settings) next.settings = state.settings;
    await DB.store(key, next);
    state = next;
    toast("同期しました");
  } catch (e) {
    cloudError = e.message || "同期できませんでした。";
    toast("同期できませんでした。設定画面を確認してください。");
  } finally {
    syncing = false;
    render();
  }
}
async function resolveConflict(keepLocal) {
  const id = state.conflict;
  if (!id || !user || syncing) return;
  if (
    !confirm(
      keepLocal
        ? "クラウドの対象データを端末の変更で置き換えますか？"
        : "端末の対象データの変更を破棄しますか？",
    )
  )
    return;
  syncing = true;
  status();
  try {
    const remote = (await Cloud.pull(account))[id];
    if (keepLocal) {
      state.pending[id].base = remote?.rev || "";
      state.pending[id].op = M.uid();
    } else {
      delete state.pending[id];
      state.revs[id] = remote?.rev || "";
      if (id === "settings")
        state.settings =
          remote && !remote.deleted ? remote.payload : M.defaults();
      else if (remote && !remote.deleted) state.products[id] = remote.payload;
      else delete state.products[id];
    }
    delete state.conflict;
    await DB.store(account, state);
  } catch (e) {
    toast("競合解消に失敗しました");
    return;
  } finally {
    syncing = false;
    render();
  }
  await synchronize();
}
function exportData() {
  const blob = new Blob(
    [
      JSON.stringify(
        {
          format: "diamond-stock-v1",
          products: products(),
          settings: settings(),
        },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const u = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = u;
  a.download = `diamond-stock-${M.localDate()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
async function importData(file) {
  try {
    if (file.size > 100 * 1024 * 1024)
      throw Error("バックアップが大きすぎます");
    const d = JSON.parse(await file.text());
    if (
      d.format !== "diamond-stock-v1" ||
      !Array.isArray(d.products) ||
      !d.products.every(validateProduct) ||
      !validateSettings(d.settings)
    )
      throw Error("ファイル形式が不正です");
    if (
      syncing ||
      !confirm(
        `${d.products.length}商品を読み込みますか？ 同じIDの商品は上書きされます。`,
      )
    )
      return;
    const old = structuredClone(state);
    for (const p of d.products) {
      state.products[p.id] = p;
      if (account !== "local")
        state.pending[p.id] = {
          value: p,
          base: state.pending[p.id]?.base ?? state.revs[p.id] ?? "",
          op: M.uid(),
        };
    }
    const labels = new Map(
      [...settings().labels, ...d.settings.labels].map((l) => [l.id, l]),
    );
    state.settings = { ...d.settings, labels: [...labels.values()] };
    if (account !== "local")
      state.pending.settings = {
        value: state.settings,
        base: state.pending.settings?.base ?? state.revs.settings ?? "",
        op: M.uid(),
      };
    try {
      await DB.store(account, state);
    } catch (e) {
      state = old;
      throw e;
    }
    render();
    toast("読み込みました");
  } catch (e) {
    toast("読み込み失敗：" + e.message);
  }
}
document.addEventListener("submit", async (e) => {
  const f = e.target;
  if (!f.matches("#productForm,#unitForm,#labelForm,[data-label-edit]")) return;
  e.preventDefault();
  if (syncing || photoBusy) return;
  const submit = f.querySelector("button[type=submit]");
  if (submit) submit.disabled = true;
  try {
    const data = new FormData(f),
      id = f.dataset.id;
    if (f.id === "productForm") {
      const name = String(data.get("name")).trim();
      if (!name) {
        toast("商品名を入力してください");
        return;
      }
      const old = state.products[id],
        kind = f.dataset.kind,
        p = {
          ...(old || {}),
          id: id || M.uid(),
          kind,
          name,
          brand: String(data.get("brand")).trim(),
          color: String(data.get("color")).trim(),
          memo: String(data.get("memo")).trim(),
          photo: photoDraft,
          labels: data.getAll("labels"),
        };
      if (kind === "clothes")
        Object.assign(p, {
          qty: Number(data.get("qty")),
          size: String(data.get("size")).trim(),
          purchase: String(data.get("purchase")),
          store: String(data.get("store")).trim(),
          price: data.get("price") === "" ? "" : Number(data.get("price")),
        });
      else {
        p.volume = String(data.get("volume") || "").trim();
        if (!old)
          p.units = Array.from({ length: Number(data.get("qty")) }, () =>
            getUnit(data),
          );
      }
      if (!validateProduct(p)) {
        toast(
          "入力内容を確認してください。商品データが大きすぎる可能性もあります。",
        );
        return;
      }
      if (
        !id &&
        products().some(
          (x) =>
            x.kind === kind &&
            x.name.toLowerCase() === name.toLowerCase() &&
            x.brand.toLowerCase() === p.brand.toLowerCase(),
        ) &&
        !confirm("同名の商品が登録済みです。別商品として登録しますか？")
      )
        return;
      if (await saveProduct(p)) {
        detail(p.id);
        toast("保存しました");
      }
    } else if (f.id === "unitForm") {
      const p = structuredClone(state.products[id]),
        u = f.dataset.unit;
      if (u) p.units = p.units.map((x) => (x.id === u ? getUnit(data, u) : x));
      else
        p.units.push(
          ...Array.from({ length: Number(data.get("qty")) }, () =>
            getUnit(data),
          ),
        );
      if (!validateProduct(p)) {
        toast("入力内容または在庫数を確認してください");
        return;
      }
      if (await saveProduct(p)) {
        detail(id);
        toast("在庫を保存しました");
      }
    } else if (f.id === "labelForm") {
      const l = await addLabel(
        f.dataset.kind,
        String(data.get("name")),
        String(data.get("color")),
      );
      if (l) {
        labelManager(f.dataset.kind);
        toast("ラベルを追加しました");
      }
    } else {
      const l = settings().labels.find((l) => l.id === id),
        name = String(data.get("name")).trim();
      if (
        !name ||
        settings().labels.some(
          (x) => x.kind === l.kind && x.id !== id && x.name === name,
        )
      ) {
        toast("ラベル名が空欄または重複しています");
        return;
      }
      if (
        await changeSettings({
          labels: settings().labels.map((x) =>
            x.id === id ? { ...x, name, color: String(data.get("color")) } : x,
          ),
        })
      ) {
        labelManager(l.kind);
        toast("ラベルを更新しました");
      }
    }
  } catch (e) {
    toast("保存できませんでした：" + e.message);
  } finally {
    if (submit) submit.disabled = false;
  }
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-color-suggestion]");
  if (b && $("productForm")) {
    $("productForm").elements.color.value = b.dataset.colorSuggestion;
    duplicateHint();
  }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "query") {
    filter[page].q = t.value;
    $("itemResults").innerHTML = itemResults(page);
  }
  if (t.closest("#productForm")) duplicateHint();
  if (t.name === "opened" || t.name === "expiry" || t.name === "months")
    updateDeadline();
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  try {
    if (["opened", "expiry", "months"].includes(t.name)) updateDeadline();
    if (t.matches("[data-color-filter]")) {
      filter[page].colors = [
        ...main.querySelectorAll("[data-color-filter]:checked"),
      ].map((el) => el.value);
      $("itemResults").innerHTML = itemResults(page);
    } else if (t.matches("[data-filter]")) {
      filter[page][t.name] = t.value;
      $("itemResults").innerHTML = itemResults(page);
    } else if (t.matches("[data-setting]"))
      await changeSettings({ [t.name]: t.value });
    else if (t.matches("[data-section]"))
      await changeSettings({
        sectionThemes: { ...settings().sectionThemes, [t.name]: t.value },
      });
    else if (t.id === "photoFile" && t.files[0]) {
      const form = $("productForm");
      photoBusy = true;
      const submit = form.querySelector("button[type=submit]");
      submit.disabled = true;
      try {
        const data = await compress(t.files[0]);
        if ($("productForm") === form) {
          photoDraft = data;
          $("photoPreview").innerHTML = `<img class="preview" src="${data}">`;
        }
      } catch (e) {
        toast(e.message);
      } finally {
        if ($("productForm") === form) {
          photoBusy = false;
          submit.disabled = false;
        }
      }
    } else if (t.id === "backupFile" && t.files[0])
      await importData(t.files[0]);
  } catch (e) {
    toast(e.message);
  }
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-action]");
  if (!b || !ready) return;
  const a = b.dataset.action,
    { id, kind, unit } = b.dataset;
  if (
    syncing &&
    !["nav", "settings", "close", "detail", "quick", "export"].includes(a)
  ) {
    toast("同期中です");
    return;
  }
  try {
    switch (a) {
      case "nav":
        page = b.dataset.page;
        render();
        window.scrollTo(0, 0);
        break;
      case "settings":
        page = "settings";
        render();
        window.scrollTo(0, 0);
        break;
      case "quick":
        page = kind;
        filter[kind] = {
          status: b.dataset.status || "",
          sort: b.dataset.sort || "updated",
          dir: b.dataset.sort === "expiry" ? "asc" : "desc",
        };
        render();
        window.scrollTo(0, 0);
        break;
      case "close":
        close();
        break;
      case "new":
        productForm(kind);
        break;
      case "detail":
        detail(id);
        break;
      case "duplicateDetail":
        if (confirm("入力中の商品登録を中止して、既存の商品を表示しますか？"))
          detail(id);
        break;
      case "edit":
        productForm(state.products[id].kind, id);
        break;
      case "delete":
        if (
          confirm("商品とすべての在庫を削除しますか？ 履歴は残りません。") &&
          (await change(id, null))
        ) {
          close();
          toast("削除しました");
        }
        break;
      case "addUnit":
        unitForm(id);
        break;
      case "editUnit":
        unitForm(id, unit);
        break;
      case "openUnit":
        if (confirm("今日を開封日として登録しますか？")) {
          const p = structuredClone(state.products[id]);
          p.units.find((x) => x.id === unit).opened = M.localDate();
          if (await saveProduct(p)) detail(id);
        }
        break;
      case "deleteUnit":
        if (
          confirm("この在庫を削除しますか？ 最後の1個なら商品も削除されます。")
        ) {
          const p = structuredClone(state.products[id]);
          p.units = p.units.filter((x) => x.id !== unit);
          if (p.units.length) {
            if (await saveProduct(p)) {
              detail(id);
              toast("在庫を削除しました");
            }
          } else if (await change(id, null)) {
            close();
            toast("在庫を削除しました");
          }
        }
        break;
      case "removePhoto":
        if (photoBusy) return;
        photoDraft = "";
        $("photoFile").value = "";
        $("photoPreview").innerHTML = '<span class="muted">写真なし</span>';
        break;
      case "labels":
        labelManager(kind);
        break;
      case "inlineLabel": {
        const f = $("productForm"),
          name = prompt("新しいラベル名");
        if (name === null) return;
        const selected = new FormData(f).getAll("labels"),
          l = await addLabel(f.dataset.kind, name, settings().labelColor);
        if (l)
          $("labelChecks").innerHTML = labelChoices(f.dataset.kind, [
            ...selected,
            l.id,
          ]);
        break;
      }
      case "deleteLabel": {
        const l = settings().labels.find((x) => x.id === id);
        if (
          confirm(`ラベル「${l.name}」を削除しますか？ 商品は削除されません。`)
        ) {
          if (
            await changeSettings({
              labels: settings().labels.filter((x) => x.id !== id),
            })
          ) {
            // Remove unused IDs from current products; stale IDs never render.
            for (const p of products().filter((x) => x.labels.includes(id)))
              await saveProduct({
                ...p,
                labels: p.labels.filter((x) => x !== id),
              });
            if (filter[l.kind].label === id) delete filter[l.kind].label;
            labelManager(l.kind);
          }
        }
        break;
      }
      case "view":
        await changeSettings({
          views: { ...settings().views, [page]: b.dataset.view },
        });
        break;
      case "clearFilter":
        filter[page] = {};
        render();
        break;
      case "labelDefault":
        await changeSettings({ labelColor: b.dataset.color });
        break;
      case "export":
        exportData();
        break;
      case "import":
        $("backupFile").click();
        break;
      case "sync":
        await synchronize();
        break;
      case "resolveLocal":
        await resolveConflict(true);
        break;
      case "resolveCloud":
        await resolveConflict(false);
        break;
      case "reload":
        location.reload();
        break;
      case "login":
        if (!cloudReady) {
          toast(
            Cloud.configured()
              ? "Firebase接続未完了です。設定の接続エラーを確認してください。"
              : "設定不足：" + Cloud.missingConfig().join("、"),
          );
          return;
        }
        if (
          products().length &&
          !confirm(
            "端末保存モードのデータはログイン後のデータとは別です。移行する場合は先にバックアップしてください。続行しますか？",
          )
        )
          return;
        await Cloud.signIn();
        break;
      case "logout":
        if (Object.keys(state.pending).length) {
          toast("未同期の変更があります。先に同期してください。");
          return;
        }
        if (syncing) {
          toast("同期中です。");
          return;
        }
        await Cloud.signOut();
        break;
      case "offlineLogout":
        if (
          confirm(
            "オフラインデータを閉じますか？ 未同期データは端末に残ります。",
          )
        ) {
          localStorage.removeItem("diamond-stock-account");
          await switchAccount("local");
        }
        break;
    }
  } catch (e) {
    toast(e.message || "操作に失敗しました");
  }
});
async function authChanged(u, error) {
  const previous = account;
  user = u;
  authSettled = true;
  if (error) cloudError = error;
  const key = u?.uid || "local";
  if (u) localStorage.setItem("diamond-stock-account", key);
  else localStorage.removeItem("diamond-stock-account");
  if (account !== key) await switchAccount(key);
  else render();
  if (!u && previous !== "local") {
    const cached = await DB.load(previous);
    if (!Object.keys(cached?.pending || {}).length) await DB.remove(previous);
  }
  if (u && navigator.onLine) await synchronize();
}
async function boot() {
  main.innerHTML = '<div class="loading">読み込み中…</div>';
  try {
    const last = localStorage.getItem("diamond-stock-account");
    if (Cloud.configured() && last) {
      await switchAccount(last);
    } else await switchAccount("local");
    if (Cloud.configured()) {
      try {
        cloudReady = await Cloud.init(authChanged);
        render();
      } catch (e) {
        cloudError =
          "Firebase接続エラー：" + (e.code || e.message || String(e));
        render();
      }
    }
  } catch (e) {
    main.innerHTML =
      '<div class="card">端末データを読み込めませんでした。ブラウザのストレージ設定をご確認ください。</div>';
  }
}
window.addEventListener("online", () => {
  if (user && !dialog.open) synchronize();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (ready) applyTheme();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && ready && !dialog.open) render();
});
if ("serviceWorker" in navigator && location.protocol !== "file:")
  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then((r) => r.update())
    .catch(console.warn);
boot();

/* Dapur Rajawali HR — activity log, view-as-staff, and Groceries (orders to vendors).
   Loaded after the main app script; uses the app's helpers (S, ACT, ADMIN, esc, RM, openModal…). */
(function () {
  "use strict";
  // list rows used by Groceries and the supplier portal
  try { const st = document.createElement("style"); st.textContent = `.sheet>*{flex-shrink:0}.sheet .tw{overflow-x:auto;overflow-y:visible}button.item{display:flex;gap:12px;align-items:center;width:100%;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:12px 14px;cursor:pointer;font:inherit;text-align:left;margin-bottom:8px}button.item:hover{border-color:var(--gold)}button.item .av{flex:none}button.item .small.muted{color:var(--muted)}button.item>div:nth-child(2){flex:1;min-width:0}button.item>div:last-child{flex:none;max-width:44%;display:flex;flex-direction:column;align-items:flex-end;gap:4px}button.item .chip{white-space:normal;text-align:right}@media (max-width:520px){button.item{flex-wrap:wrap}button.item>div:last-child{max-width:none;width:100%;flex-direction:row;flex-wrap:wrap;justify-content:flex-end;align-items:center}}`; document.head.appendChild(st); } catch (_) {}
  const me = () => window.__drMe || {};
  const sbc = () => window.__sb;
  const lvlOf = (m, role) => { if (!m || m.status !== "approved" || m.role === "vendor") return 0; if (m.role === "super") return 3; if (m.gro_access === "none") return 0; const g = m.gro_access === "manage" ? 3 : m.gro_access === "order" || m.can_order ? 2 : m.gro_access === "view" ? 1 : 0; return g || (/head of chef/i.test(role || "") ? 2 : 0); };
  const groLevel = () => (S.viewAs ? S.viewAs.lvl || 0 : lvlOf(me(), S.myHr && S.myHr.role));
  const canView = () => groLevel() >= 1, canOrder = () => groLevel() >= 2, canManage = () => groLevel() >= 3;
  const nowIso = () => new Date().toISOString();
  const rid = (n = 6) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
  const r2 = (x) => Math.round((+x || 0) * 100) / 100;
  const tomorrow = () => addDays(todayStr(), 1);

  /* ======================= ACTIVITY LOG ======================= */
  const L = {
    punch: (d) => (d.k === "out" ? "Clocked out" : "Clocked in"), leaveSubmit: "Applied for leave", leaveDecide: "Decided a leave request", sign: "Acknowledged contract",
    regSubmit: "Sent staff registration", editReg: "Edited registration", saveMyDocs: "Updated health documents", approve: "Issued / updated contract", reject: "Rejected staff registration",
    endYes: "Ended a contract", endContract: "Ended a contract", saveDay: "Edited attendance", clearDay: "Removed an attendance day", copyAbove: "Added attendance (same as above)",
    headDecide: "Department head pay decision", superDecide: "Super Admin pay decision", submitPay: "Sent pay for approval", markPaid: "Marked pay as paid", pnPay: "Paid now (Pay now)",
    payPushBack: "Sent pay back to draft", payReopen: "Reopened a paid payment", payChangePeriod: "Changed a pay period", saveSettings: "Changed settings", mapSave: "Changed the system map",
    mxSave: "Changed access matrix", flowSave: "Changed approval flow", tplSave: "Saved a contract template", tplApprove: "Approved a contract template", addAdj: "Added a pay adjustment",
    delAdj: "Removed a pay adjustment", ooSet: "Set a one-off payment", finalise: "Finalised a payslip", finaliseAll: "Finalised payslips", resendSlip: "Resent a payslip", resendMail: "Resent an email",
    addHol: "Added a public holiday", delHol: "Removed a public holiday", resetHolYes: "Reset public holidays", pnSaveDraft: "Saved a Pay now draft", saveDraftTerms: "Saved contract terms draft",
    archToggle: "Changed archive", stockSave: "Checked stock", poApprove: "Approved grocery order", poReject: "Returned grocery order", poSend: "Sent grocery order", paySave: "Recorded vendor payment", venDecide: "Decided vendor registration", vendToggle: "Changed vendor status", itSave: "Added grocery item", ackSave: "Changed acknowledgements", emSave: "Changed email events",
  };
  const SKIP = new Set(["tab", "stab", "close", "scrim", "refresh", "pickMonth"]);
  const human = (k) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
  function logCtx(ctx) {
    const lab = L[ctx.name]; const action = typeof lab === "function" ? lab(ctx.el) : lab || human(ctx.name);
    let about = null, detail = "";
    for (const p of ctx.paths) { const s = p.split("/"); if ((s[0] === "self" || s[0] === "hr") && s[1] && s[1] !== me().app_uid) { about = s[1]; }
      if (s[0] === "hr" && s[2] === "pay" && s[3]) detail = "Pay " + s[3].replace("_", " to "); if (s[2] === "att" && s[3]) detail = detail || "Attendance " + s[3]; }
    window.__drLog && window.__drLog(action, { about: about || undefined, aboutName: about ? nameOf(about) : undefined, detail: detail || undefined, ref: ctx.paths.slice(0, 4) });
  }
  if (window.__drLog && !window.__drLog.__w) { const _l = window.__drLog; window.__drLog = function (a, x) { if (window.__drCtx) window.__drCtx.logged = true; return _l(a, x); }; window.__drLog.__w = true; }
  function wrapActs() {
    for (const k of Object.keys(ACT)) { const f = ACT[k]; if (typeof f !== "function" || f.__w || SKIP.has(k)) continue;
      const w = async function (el, ev) { const ctx = { name: k, paths: [], el: el && el.dataset ? { ...el.dataset } : {} }; const prev = window.__drCtx; window.__drCtx = ctx;
        try { return await f.call(this, el, ev); } finally { window.__drCtx = prev; if (!ctx.logged && ctx.paths.length && !ctx.paths.every((p) => p.startsWith("log/"))) logCtx(ctx); } };
      w.__w = true; ACT[k] = w; }
  }
  S.logs = null;
  async function loadLogs(force) {
    if (S.logs && !force) return; const q = sbc().from("docs").select("path,data").eq("parent", "log").order("updated_at", { ascending: false }).limit(400);
    const { data } = await q; S.logs = (data || []).map((r) => ({ id: r.path, ...r.data })); softRender();
  }
  const roleChip = (r) => `<span class="chip ${r === "super" || r === "admin" ? "gold" : r === "vendor" ? "info" : ""}">${{ super: "Super Admin", admin: "Admin", head: "Head", staff: "Staff", vendor: "Vendor" }[r] || r || ""}</span>`;
  function logList(list, showWho) {
    if (!list) return `<div class="loader">Loading activity…</div>`; if (!list.length) return `<div class="empty">No activity yet.</div>`;
    return `<div class="tw"><table class="t"><thead><tr><th>When</th>${showWho ? "<th>Who</th>" : ""}<th>What</th><th>About</th></tr></thead><tbody>${list.map((x) => `<tr><td class="small num" style="white-space:nowrap">${fmtDT(x.at)}</td>${showWho ? `<td>${esc(x.byName || "")} ${roleChip(x.role)}</td>` : ""}<td>${esc(x.action)}${x.detail ? `<div class="tiny muted">${esc(x.detail)}</div>` : ""}</td><td class="small">${esc(x.aboutName || "")}</td></tr>`).join("")}</tbody></table></div>`;
  }
  ADMIN.activity = () => {
    loadLogs(); const L2 = S.logs; const who = S.f.f_logWho || "", qq = (S.f.f_logQ || "").toLowerCase();
    const people = L2 ? [...new Map(L2.map((x) => [x.by, x.byName])).entries()] : [];
    const list = L2 && L2.filter((x) => (!who || x.by === who || x.about === who) && (!qq || JSON.stringify(x).toLowerCase().includes(qq)));
    return `<div class="card"><div class="row between"><h2>Activity</h2><button class="btn sm" data-act="logRefresh">Refresh</button></div><p class="small muted">Everything people did in the app: clock-ins, leave, contracts, pay, orders and vendor deliveries. Staff and vendors only see their own.</p>
    <div class="form">${sel("f_logWho", "Person", [["", "Everyone"], ...people.map(([u, n]) => [u, n])], "", { attrs: "data-rerender" })}${inp("f_logQ", "Search", "", { ph: "e.g. clocked, PO-, Razman" })}</div>
    ${logList(list && list.slice(0, 300), true)}</div>`;
  };
  ACT.logRefresh = () => loadLogs(true);
  document.addEventListener("input", (e) => { if (e.target.id === "f_logQ") { clearTimeout(S._lq); S._lq = setTimeout(render, 300); } });
  S.myLogs = null;
  async function loadMyLogs() { if (S.myLogs) return; S.myLogs = []; const { data } = await sbc().from("docs").select("path,data").eq("parent", "log").order("updated_at", { ascending: false }).limit(100); S.myLogs = (data || []).map((r) => r.data).filter((x) => x.by === S.uid || x.about === S.uid); softRender(); }

  /* ======================= VIEW AS STAFF ======================= */
  const STAFF_SUBS = ["mySelf", "myHr", "myAtt", "myAttPrev", "myLeave", "myPay"];
  function restartStaffSubs() { STAFF_SUBS.forEach((k) => { try { unsub(k); } catch (_) {} }); S.mySelf = undefined; S.myHr = undefined; S.myAtt = {}; S.myLeave = []; S.myPay = []; S.myLogs = null; startStaffSubs(); }
  ACT.viewAs = (el) => { const u = (el && el.dataset.uid) || (el && el.dataset.pick === "1" ? S.f.f_viewAsU : "") || S.openStaff; if (!u) return toast("Choose a staff member first.");
    sbc().from("members").select("status,role,gro_access,can_order").eq("app_uid", u).maybeSingle().then(({ data }) => { if (S.viewAs && S.viewAs.uid === u) { S.viewAs.lvl = lvlOf(data, (S.hr[u] || {}).role); render(); } }); closeModal(); S.viewAs = { own: S.viewAs ? S.viewAs.own : S.uid, uid: u }; S.uid = u; window.__drReadOnly = true; restartStaffSubs(); S.mode = "staff"; S.stab = "clock"; S.f = {}; render(); window.scrollTo(0, 0); };
  ACT.exitViewAs = () => { if (!S.viewAs) return; S.uid = S.viewAs.own; S.viewAs = null; window.__drReadOnly = false; restartStaffSubs(); S.mode = "admin"; S.f = {}; render(); };
  const _toggleMode = ACT.toggleMode; ACT.toggleMode = (el) => { if (S.viewAs) return ACT.exitViewAs(); return _toggleMode(el); };
  const _staffSheet = staffSheet;
  staffSheet = function () { const h = _staffSheet(); const u = S.openStaff; if (!S.self[u]) return h;
    return `<div class="row" style="gap:8px;margin-bottom:8px"><button class="btn sm" data-act="viewAs" data-uid="${esc(u)}">👁 View their portal</button><span class="tiny muted">See exactly what ${esc(nameOf(u).split(" ")[0])} sees. View only.</span></div>` + h; };

  /* ======================= GROCERIES (orders, stock) & VENDORS ======================= */
  const VD = () => window.__drVend || { SUPPLY_CATS: [], PAY_TERMS: [["COD", "COD"]], VTYPE: {}, catName: (k) => k, termName: (t) => t || "COD" };
  const CATN = { V: "Sayur & herba", B: "Buah", A: "Ayam, daging & telur", L: "Ikan & makanan laut", K: "Barang kering", R: "Rempah, sos & perasa", S: "Susu, santan & sejuk beku", M: "Minuman & ais", P: "Pembungkusan & pakai buang", G: "Gas memasak", C: "Bahan pencuci", O: "Lain-lain", F: "Fresh & eggs", D: "Dry goods" };
  const CAT_LIST = () => Object.entries(CATN).filter(([k]) => !"FD".includes(k));
  const UNITS = ["kg", "g", "pcs", "biji", "ikat", "paket", "pek", "botol", "tin", "kotak", "karton", "papan", "beg", "guni", "keping", "tong", "L", "ml"];
  const ST = { review: ["Waiting for owner approval", "warn"], rejected: ["Returned — needs changes", "bad"], sent: ["Sent — waiting for vendor", "info"], accepted: ["Accepted by vendor", "info"], delivered: ["Delivered — check it", "gold"], received: ["Received", "ok"], issue: ["Problem reported", "bad"], cancelled: ["Cancelled", ""] };
  const LEVEL_NAME = { 0: "No access", 1: "View only", 2: "Order & stock", 3: "Manage (approve, vendors, payments)" };
  const mmm = (d) => (d ? new Date(d.slice(0, 10) + "T00:00").toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "");
  S.gro = { items: [], vendors: {}, prices: {}, orders: {}, stock: null, ready: false };
  let groStarted = false;
  const parseItems = (arr) => (arr || []).map((r) => (Array.isArray(r) ? { id: r[0], name: r[1], unit: r[2], packQty: r[3], packPrice: r[4], note: r[5] || "", cat: r[6] || "O", per: r[3] && r[4] ? r2(r[4] / r[3]) : null, last: r[7] != null ? { price: r[7], unit: r[8], at: r[9] } : null } : r));
  function startGro() {
    if (groStarted || !canView() || !S.db) return; groStarted = true; const db = S.db;
    sub("groItems", () => db.doc("cat/items").onSnapshot((s) => { const d = s.exists ? s.data() : {}; S.gro.items = parseItems(d.items); S.gro.ready = true; softRender(); }, err));
    sub("groVend", () => db.collection("vend").onSnapshot((q) => { const o = {}; q.docs.forEach((d) => (o[d.id] = { uid: d.id, ...d.data() })); S.gro.vendors = o; Object.keys(o).forEach((u) => sub("groPrice:" + u, () => db.doc(`vend/${u}/prices`).onSnapshot((s) => { S.gro.prices[u] = (s.exists && s.data().items) || {}; softRender(); }, err))); softRender(); }, err));
    sub("groPO", () => db.collection("po").onSnapshot((q) => { const o = {}; q.docs.forEach((d) => (o[d.id] = { id: d.id, ...d.data() })); S.gro.orders = o; softRender(); }, err));
    sub("groStock", () => db.doc("stock/current").onSnapshot((s) => { S.gro.stock = s.exists ? s.data() : { items: {} }; softRender(); }, err));
    if (canManage()) loadVendRegs();
  }
  const item = (id) => S.gro.items.find((i) => i.id === id);
  const showPrice = () => canManage();
  const vLabel = (o) => o.vendorName || (o.vendor ? vName(o.vendor) : "Vendor not chosen yet");
  const vName = (u) => { const v = S.gro.vendors[u] || {}; return v.bizName || v.name || "Vendor"; };
  const priceFor = (vu, id) => { const p = (S.gro.prices[vu] || {})[id]; if (p && p.price > 0) return { price: +p.price, src: "vendor" }; const it = item(id); return { price: it && it.per ? it.per : 0, src: "target" }; };
  // price written on a purchase order = the vendor's own price only (never our target price); first orders go out without a price
  const vendorPrice = (vu, id) => { const p = (S.gro.prices[vu] || {})[id]; return p && p.price > 0 ? r2(p.price) : 0; };
  const poTotal = (lines) => r2((lines || []).reduce((n, l) => n + (+l.qty || 0) * (+l.price || 0), 0));
  const stChip = (s) => `<span class="chip ${(ST[s] || ["", ""])[1]}">${(ST[s] || [s])[0]}</span>`;
  const activeVendors = () => Object.values(S.gro.vendors).filter((v) => v.active !== false);
  const termsOf = (o) => o.terms || (S.gro.vendors[o.vendor] || {}).terms || "COD";
  const dueOf = (o) => { const t = termsOf(o); return addDays(o.deliverOn, t === "COD" ? 0 : +t || 0); };
  const payable = (o) => ["delivered", "received", "issue"].includes(o.status);
  const isPaid = (o) => o.payment && o.payment.status === "paid";
  function payChip(o) { if (!payable(o)) return ""; if (isPaid(o)) return `<span class="chip ok">Paid ${fmtD(o.payment.date)}</span>`; const due = dueOf(o);
    return due < todayStr() ? `<span class="chip bad">Overdue · due ${fmtD(due)}</span>` : `<span class="chip warn">Unpaid · due ${fmtD(due)}</span>`; }
  function lastBought(id) { let lb = null; Object.values(S.gro.orders).forEach((o) => (o.supply ? o.supply.lines : []).forEach((l) => { if (l.id === id && (!lb || o.deliverOn > lb.at)) lb = { price: l.price, unit: l.unit, at: o.deliverOn, v: o.vendorName }; }));
    const it = item(id); return lb || (it && it.last ? { ...it.last, v: "Groceries Log" } : null); }
  function lastLine(id, vu) { const it = item(id); const bits = []; const st = ((S.gro.stock || {}).items || {})[id];
    if (st && st.qty != null) bits.push(`in stock ${r2(st.qty)} ${esc((it && it.unit) || "")}`);
    const vp = vu && (S.gro.prices[vu] || {})[id]; if (showPrice() && vp && vp.price > 0 && vp.at) bits.push(`vendor price RM ${(+vp.price).toFixed(2)} (${mmm(vp.at)})`);
    const lb = lastBought(id); if (lb && showPrice()) bits.push(`last bought RM ${(+lb.price).toFixed(2)}/${esc(lb.unit || (it && it.unit) || "")} (${mmm(lb.at)})`);
    const lbx = st && st.lastBuy; if (lbx && !showPrice()) bits.push(`last delivered ${r2(lbx.qty)} ${esc(lbx.unit || (it && it.unit) || "")} on ${fmtD(lbx.at)}`);
    return bits.length ? `<div class="tiny muted">${bits.join(" · ")}</div>` : ""; }
  async function notify(id, event) { try { const r = await sbc().functions.invoke("send-mail", { body: { kind: "po_event", id, event } }); if (r.error) throw r.error; } catch (_) { toast("Saved. The email notification didn't send."); } }

  /* ---- item search (one name per item: type "cili" to see every cili item) ---- */
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const squash = (s) => norm(s).replace(/ /g, "");
  function lev(a, b) { if (Math.abs(a.length - b.length) > 3) return 9; const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; }
  function findItems(q) { const toks = norm(q).split(" ").filter(Boolean); if (!toks.length) return [];
    return S.gro.items.filter((i) => { const h = norm(i.name + " " + i.note); return toks.every((t) => h.includes(t)); }).sort((a, b) => (norm(b.name).startsWith(toks[0]) ? 1 : 0) - (norm(a.name).startsWith(toks[0]) ? 1 : 0) || a.name.localeCompare(b.name)).slice(0, 12); }
  function similarItems(name) { const s = squash(name), n = norm(name); if (!s) return [];
    return S.gro.items.filter((i) => { const t = squash(i.name), tn = norm(i.name.replace(/\(.*?\)/g, "")); return t === s || (s.length >= 4 && (t.includes(s) || s.includes(squash(tn)))) || lev(s, squash(tn)) <= 2 || n.split(" ").some((w) => w.length >= 4 && tn.split(" ").includes(w)); }).slice(0, 8); }
  const pickBox = (ctx, i, ph) => `<div class="pick" style="position:relative"><input data-pick="${ctx}" data-i="${i}" placeholder="${esc(ph || "Type to search, e.g. cili")}" autocomplete="off" style="width:100%"><div class="pick-list" style="display:flex;flex-direction:column;gap:2px;margin-top:4px"></div></div>`;
  function pickListHtml(ctx, i, q) { const hits = findItems(q); const exact = hits.some((h) => squash(h.name) === squash(q));
    let h = hits.map((x) => `<button type="button" class="btn sm ghost" style="justify-content:flex-start;text-align:left" data-act="pickItem" data-ctx="${ctx}" data-i="${i}" data-id="${esc(x.id)}">${esc(x.name)} <span class="tiny muted">· ${esc(x.unit)} · ${esc(CATN[x.cat] || "")}</span></button>`).join("");
    if (!hits.length && norm(q).length >= 2) h += `<span class="tiny muted">No item called “${esc(q)}”.</span>`;
    if (ctx === "po" && !exact && norm(q).length >= 3) h += `<button type="button" class="btn sm" style="justify-content:flex-start" data-act="pickNew" data-i="${i}" data-q="${esc(q)}">➕ New item “${esc(q)}” (only if it's not in the list above)</button>`;
    return h; }
  document.addEventListener("input", (e) => { const t = e.target; if (!t.dataset || !t.dataset.pick) return; const box = t.parentElement.querySelector(".pick-list"); if (box) box.innerHTML = t.value.trim() ? pickListHtml(t.dataset.pick, t.dataset.i, t.value) : ""; });
  ACT.pickItem = (el) => { const { ctx, i, id } = el.dataset;
    if (ctx === "po") { const l = S.f.po.lines[+i]; if (S.f.po.lines.some((x, k) => k !== +i && x.item === id)) return toast("That item is already in this order — change its quantity instead."); l.item = id; delete l.unit; drawModal(); autosave(); }
    else if (ctx === "stock") { S.stockAdd = Array.from(new Set([...(S.stockAdd || []), id])); render(); } };
  ACT.pickNew = (el) => { const l = S.f.po.lines[+el.dataset.i]; const q = el.dataset.q.trim(); l.item = "__new"; l.nname = q.replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()); l.ncat = "O"; l.nunit = "kg"; l.sure = false; drawModal(); autosave(); };

  /* ---- stock ---- */
  const stockOf = () => S.gro.stock || { items: {} };
  function stockState() { const s = stockOf(); const last = s.lastCountAt;
    const lastOrder = Object.values(S.gro.orders).map((o) => o.createdAt || "").sort().pop() || "";
    if (!last) return { ok: false, msg: "The stock hasn't been checked yet" };
    const ok = !lastOrder || last > lastOrder;
    return { ok, msg: ok ? `Stock checked ${fmtDT(last)}` : `Stock last checked ${fmtDT(last)}, before the last order` }; }
  function ymdLocal(iso) { const x = new Date(iso); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; }
  const trackedIds = () => { const s = stockOf(); const ids = new Set(Object.keys(s.items || {})); (S.stockAdd || []).forEach((i) => ids.add(i)); return [...ids].filter(item); };
  function stockView() {
    const s = stockOf(); const st = stockState(); const can = canOrder(); const ids = trackedIds(); const m = todayStr().slice(0, 7);
    const spendM = {}; Object.values(S.gro.orders).filter((o) => (o.deliverOn || "").startsWith(m) && o.supply).forEach((o) => o.supply.lines.forEach((l) => (spendM[l.id] = (spendM[l.id] || 0) + l.qty * l.price)));
    let totVal = 0;
    const rows = ids.map(item).sort((a, b) => (a.cat || "").localeCompare(b.cat || "") || a.name.localeCompare(b.name)).map((it) => { const r = (s.items || {})[it.id] || {}; const lb = r.lastBuy || lastBought(it.id); const price = lb ? +lb.price : it.per || 0; const val = r.qty != null ? r.qty * price : 0; totVal += val;
      const cur = S.f["stk_" + it.id] !== undefined ? S.f["stk_" + it.id] : r.qty != null ? r.qty : "";
      return `<tr><td>${esc(it.name)}<div class="tiny muted">${esc(CATN[it.cat] || "")}</div></td><td>${esc(it.unit)}</td>
        <td style="width:110px">${can ? `<input type="number" min="0" step="0.01" data-stk="${esc(it.id)}" value="${esc(cur)}" style="width:100%" placeholder="count">` : `<b>${r.qty != null ? r2(r.qty) : "—"}</b>`}${r.countedAt ? `<div class="tiny muted">counted ${fmtD(r.countedAt)}</div>` : ""}${r.addedSinceCount ? `<div class="tiny">+${r2(r.addedSinceCount)} delivered since</div>` : ""}</td>
        <td class="small">${r.lastBuy ? `<b>+${r2(r.lastBuy.qty)}</b> ${esc(r.lastBuy.unit || it.unit)}<div class="tiny muted">${fmtD(r.lastBuy.at)}${r.lastBuy.po ? " · " + esc(r.lastBuy.po) : ""}</div>` : "—"}</td>
        <td class="small">${r.lastOut ? `<b>−${r2(r.lastOut.qty)}</b> ${esc(it.unit)}<div class="tiny muted">${fmtD(r.lastOut.from)} → ${fmtD(r.lastOut.to)}</div>` : "—"}</td>
        ${showPrice() ? `<td class="small">${lb ? `RM ${(+lb.price).toFixed(2)}<div class="tiny muted">${esc(lb.v || lb.vendor || "")} · ${fmtD(lb.at)}</div>` : "—"}</td><td class="r num">${val ? RM(val) : "—"}</td><td class="r num">${spendM[it.id] ? RM(spendM[it.id]) : "—"}</td>` : ""}</tr>`; }).join("");
    return `<div class="card" style="gap:8px;margin-top:8px;background:var(--sunk)"><div class="row between" style="flex-wrap:wrap;gap:8px"><div><b>Stock</b><div class="small muted">Each time you order an item, the order form asks how much of that item you have now — only the items you're ordering. You can also update everything here any time${s.lastCountAt ? ` (last full update ${fmtDT(s.lastCountAt)}${s.lastCountByName ? " by " + esc(s.lastCountByName) : ""})` : ""}.</div></div></div>
      <p class="tiny muted"><b>Last in</b> = the last delivery received (added to stock automatically). <b>Used (out)</b> = how much was used between the last two stock checks.</p></div>
      ${can ? `<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><div style="flex:1;min-width:220px">${pickBox("stock", 0, "Add an item to the stock list — type e.g. bawang")}</div></div>` : ""}
      <div class="tw"><table class="t"><thead><tr><th>Item</th><th>Unit</th><th>In stock</th><th>Last in</th><th>Used (out)</th>${showPrice() ? `<th>Last price</th><th class="r">Value</th><th class="r">Spent ${esc(monthName(m).split(" ")[0])}</th>` : ""}</tr></thead><tbody>${rows || `<tr><td colspan="8" class="muted">No items in the stock list yet.${can ? " Add the items you keep in the kitchen above, then count them." : ""}</td></tr>`}</tbody>
      ${rows && showPrice() ? `<tfoot><tr><td colspan="6" class="r"><b>Stock value (at last price)</b></td><td class="r num"><b>${RM(totVal)}</b></td><td class="r num"><b>${RM(Object.values(spendM).reduce((a, b) => a + b, 0))}</b></td></tr></tfoot>` : ""}</table></div>
      ${can && ids.length ? `<div class="row"><button class="btn gold" data-act="stockSave" ${S.busy ? "disabled" : ""}>Save stock</button><span class="small muted">The numbers shown are the current stock (last check + deliveries received). Change any that are different, enter 0 if none.</span></div>` : ""}
      ${(s.history || []).length ? `<details><summary class="small">Count history</summary>${s.history.slice().reverse().slice(0, 30).map((h) => `<div class="small">${fmtDT(h.at)} · ${esc(h.byName || "")} · ${h.n} items</div>`).join("")}</details>` : ""}`;
  }
  document.addEventListener("input", (e) => { const t = e.target; if (t.dataset && t.dataset.stk) S.f["stk_" + t.dataset.stk] = t.value; });
  ACT.stockSave = async () => { const s = stockOf(); const ids = trackedIds(); const items = { ...(s.items || {}) }; const at = nowIso(); const missing = [];
    for (const id of ids) { const v = S.f["stk_" + id] !== undefined ? S.f["stk_" + id] : (items[id] || {}).qty; if (v === "" || v == null || isNaN(+v)) { missing.push(item(id).name); continue; }
      items[id] = withOut(items[id], r2(v), at); }
    if (missing.length) return toast(`Enter a count for: ${missing.slice(0, 4).join(", ")}${missing.length > 4 ? "…" : ""}`);
    const hist = [...(s.history || []), { at, by: S.uid, byName: me().name || "", n: ids.length }].slice(-120);
    S.busy = true; render();
    try { await S.db.doc("stock/current").update({ items, lastCountAt: at, lastCountBy: S.uid, lastCountByName: me().name || "", history: hist });
      await S.db.doc("stock/c" + Date.now().toString(36)).set({ at, by: S.uid, byName: me().name || "", counts: Object.fromEntries(ids.map((id) => [id, items[id].qty])) });
      S.gro.stock = { ...s, items, lastCountAt: at, lastCountBy: S.uid, lastCountByName: me().name || "", history: hist };
      ids.forEach((id) => delete S.f["stk_" + id]); S.stockAdd = []; window.__drLog("Checked stock", { detail: `${ids.length} items` }); toast("Stock saved");
 } catch (e) { toast(writeErr(e)); } finally { S.busy = false; render(); } };
  function withOut(r0, qty, at) { const r = { ...(r0 || {}) }; if (r.qty != null && r.countedAt) { const used = r2(+r.qty - qty); if (used > 0) r.lastOut = { qty: used, from: r.countedAt, to: at }; }
    return { ...r, qty, countedAt: at, countedBy: S.uid, addedSinceCount: 0 }; }
  async function addToStock(o) { if (o.stockAdded || !o.supply) return; const s = stockOf(); const items = { ...(s.items || {}) };
    const CV = { "g>kg": 0.001, "kg>g": 1000, "ml>L": 0.001, "L>ml": 1000 }; const cv = (q, a, b) => (a === b ? q : CV[a + ">" + b] != null ? q * CV[a + ">" + b] : null);
    o.supply.lines.forEach((l) => { const it = item(l.id); if (!it) return; const ou = (o.lines.find((x) => x.id === l.id) || {}).unit || it.unit;
      const q = cv(+l.qty || 0, l.unit, ou); const r = { ...(items[l.id] || {}) }; // stock kept in the ordered unit (e.g. 600 g delivered = 0.6 kg)
      if (q != null) { r.qty = r2((+r.qty || 0) + q); r.addedSinceCount = r2((+r.addedSinceCount || 0) + q); }
      r.lastBuy = { qty: q != null ? r2(q) : l.qty, price: q ? r2(l.qty * l.price / q) : l.price, unit: q != null ? ou : l.unit, at: o.deliverOn, po: o.no, vendor: o.vendorName }; items[l.id] = r; });
    await S.db.doc("stock/current").update({ items }); S.gro.stock = { ...s, items }; await S.db.doc("po/" + o.id).update({ stockAdded: true }); o.stockAdded = true; }

  /* ---- lists ---- */
  function orderCard(o) {
    const sup = o.supply; const tot = sup ? sup.total : o.estTotal;
    return `<button class="item" data-act="poOpen" data-id="${esc(o.id)}" style="text-align:left;width:100%"><div class="av" style="font-size:.8rem">${esc((o.vendorName || "?").slice(0, 2).toUpperCase())}</div>
      <div style="flex:1;min-width:0"><b>${esc(o.no)}</b> · ${esc(vLabel(o))}<div class="small muted">Deliver ${fmtD(o.deliverOn)} · ${(o.lines || []).length} items · by ${esc(o.byName || "")}</div></div>
      <div style="text-align:right">${stChip(o.status)}${canManage() ? payChip(o) : ""}${showPrice() ? `<div class="small num">${RM(tot || 0)}${sup ? "" : " est."}</div>` : ""}</div></button>`;
  }
  function ordersBlock() {
    const all = Object.values(S.gro.orders).sort((a, b) => (b.deliverOn || "").localeCompare(a.deliverOn || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    const cnt = (s) => all.filter((o) => o.status === s).length;
    const f = S.f.f_poF || (canManage() && cnt("review") ? "review" : "open"); const vf = S.f.f_poV || "";
    const list = all.filter((o) => (f === "all" || (f === "open" ? !["received", "cancelled"].includes(o.status) : o.status === f)) && (!vf || o.vendor === vf));
    return `<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${[["open", "Open"], ["review", `${canManage() ? "To approve" : "Waiting for approval"} (${cnt("review")})`], ["sent", `At vendor (${cnt("sent") + cnt("accepted")})`], ["delivered", `To check (${cnt("delivered")})`], ["issue", `Problems (${cnt("issue")})`], ["received", "Received"], ["all", "All"]].map(([k, l]) => `<button class="btn sm ${f === k ? "gold" : "ghost"}" data-act="poFilter" data-k="${k}">${l}</button>`).join("")}</div>
      ${Object.keys(S.gro.vendors).length > 1 ? `<div class="form" style="margin-top:6px">${sel("f_poV", "Vendor", [["", "All vendors"], ...Object.values(S.gro.vendors).map((v) => [v.uid, v.bizName || v.name])], "", { attrs: "data-rerender" })}</div>` : ""}
      <div class="list" style="margin-top:8px">${list.map(orderCard).join("") || `<div class="empty">No orders here.</div>`}</div>`;
  }
  ACT.poFilter = (el) => { S.f.f_poF = el.dataset.k; render(); };
  function groHeader() {
    const t = tomorrow(); const all = Object.values(S.gro.orders); const tm = all.filter((o) => o.deliverOn === t && !["cancelled", "rejected"].includes(o.status));
    const mine = all.filter((o) => o.by === S.uid).sort((a, b) => (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || ""))[0]; const st = stockState();
    const lastH = mine && (mine.history || []).slice(-1)[0];
    return `<div class="card"><div class="row between" style="flex-wrap:wrap;gap:8px"><div><h2>Groceries</h2><p class="small muted">Order for the next day (checking the stock of each item you order), the owner approves, the vendor is notified and delivers, and records what was actually supplied${showPrice() ? " with a receipt" : ""}.</p></div>${canOrder() ? `<button class="btn gold" data-act="poNew">+ New order</button>` : `<span class="chip">${esc(LEVEL_NAME[groLevel()])}</span>`}</div>
      ${mine ? `<button class="item" data-act="poOpen" data-id="${esc(mine.id)}" style="text-align:left;width:100%;background:var(--sunk)"><div style="flex:1"><span class="tiny muted">YOUR LAST ORDER</span><div><b>${esc(mine.no)}</b> · ${esc(vLabel(mine))} · deliver ${fmtD(mine.deliverOn)}</div><div class="small muted">${lastH ? `${esc(lastH.action)} · ${fmtDT(lastH.at)}${lastH.who ? " · " + esc(lastH.who) : ""}${lastH.note ? ` — “${esc(lastH.note)}”` : ""}` : ""}</div></div>${stChip(mine.status)}</button>` : ""}
      <div class="grid3"><div class="stat"><span class="v num">${tm.length}</span><span class="l">For tomorrow (${fmtD(t)})</span></div><div class="stat"><span class="v num">${all.filter((o) => o.status === "review").length}</span><span class="l">Waiting for approval</span></div><div class="stat"><span class="v num">${all.filter((o) => o.status === "delivered" || o.status === "issue").length}</span><span class="l">Delivered — check / problems</span></div></div>
      </div>`;
  }
  const subTabs = (key, cur, list) => `<div class="row" style="gap:6px;flex-wrap:wrap">${list.map(([k, l, c]) => `<button class="btn sm ${cur === k ? "gold" : "ghost"}" data-act="subTab" data-key="${key}" data-k="${k}">${l}${c ? ` (${c})` : ""}</button>`).join("")}</div>`;
  ACT.subTab = (el) => { S[el.dataset.key] = el.dataset.k; S.f = {}; S.stockAdd = []; if (el.dataset.k !== "stock") S.afterCount = false; render(); };
  function groBody() {
    startGro(); if (!S.gro.ready) return `<div class="loader">Loading groceries…</div>`;
    const t = S.groTab || "orders"; const st = stockState();
    const tabs = [["orders", "Orders"], ["stock", "Stock"]].concat(showPrice() ? [["spend", "Spending"], ["items", "Items & prices"]] : []); if (me().role === "super" && !S.viewAs) tabs.push(["access", "Access"]);
    const body = t === "stock" ? stockView() : t === "spend" && showPrice() ? spendView() : t === "items" && showPrice() ? itemsView() : t === "access" && me().role === "super" && !S.viewAs ? accessView() : ordersBlock();
    return groHeader() + `<div class="card">${subTabs("groTab", t, tabs)}${body}</div>`;
  }
  function groStaffView() { return groBody(); }
  ADMIN.groceries = () => (canView() ? groBody() : `<div class="card"><h2>Groceries</h2><p class="small muted">You don't have access to groceries. Ask the Super Admin to share it with you.</p></div>`);

  /* ---- new / edit order ---- */
  /* ---- drafts: autosave while typing + Save draft button (kept in the database, so it works on any device) ---- */
  const draftPath = (editId) => `stock/draft_${S.uid}${editId ? "_" + editId : ""}`;
  const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const hasContent = (po) => po && (po.lines || []).some((l) => l.item || l.qty || l.have || l.nname);
  function draftStatus(t) { const e = document.getElementById("poDraftSt"); if (e) e.textContent = t; }
  async function saveDraft(manual) { const po = S.f && S.f.po; if (!po || window.__drReadOnly) return; const at = nowIso(); const k = draftPath(po.editId);
    lsSet("dr:" + k, { po, at }); S.f.draftAt = at;
    try { await S.db.doc(k).set({ po, at, by: S.uid }); draftStatus(`Draft saved ${fmtT ? fmtT(at) : at.slice(11, 16)}`); if (manual) toast("Draft saved — you can continue later, on any device."); }
    catch (_) { draftStatus("Draft saved on this device"); if (manual) toast("Draft saved on this device."); } }
  function autosave() { if (!S.f || !S.f.po) return; draftStatus("Saving…"); clearTimeout(S._ds); S._ds = setTimeout(() => saveDraft(false), 1200); }
  async function clearDraft(editId) { const k = draftPath(editId); lsSet("dr:" + k, null); try { await S.db.doc(k).set({ cleared: true, at: nowIso() }); } catch (_) {} }
  async function loadDraft(editId) { const k = draftPath(editId); let d = lsGet("dr:" + k);
    try { const r = await S.db.doc(k).get(); const x = r.exists ? r.data() : null; if (x && !x.cleared && (!d || x.at > d.at)) d = x; if (x && x.cleared && d && x.at > d.at) d = null; } catch (_) {}
    return d && hasContent(d.po) ? d : null; }
  ["input", "change"].forEach((ev) => document.addEventListener(ev, (e) => { const t = e.target; if (!t.dataset) return; if ((t.dataset.po || t.dataset.pick === "po") && S.f && S.f.po) autosave(); if ((t.dataset.apq !== undefined || t.dataset.apn !== undefined || t.dataset.apu !== undefined || t.dataset.apv || t.id === "f_apNote") && S.openPO) apSave(); }));
  ACT.poDraftSave = () => { clearTimeout(S._ds); saveDraft(true); };
  ACT.poDraftDiscard = async () => { const editId = S.f.po && S.f.po.editId; await clearDraft(editId); toast("Draft discarded"); if (editId) ACT.poEdit({ dataset: { id: editId } }); else { S.f = { po: { vendor: "", date: tomorrow(), lines: [{ item: "", qty: "" }], note: "" } }; drawModal(); } };
  // approval adjustments (quantities, names, units, vendor, note) are kept per order until approved/returned
  const apKeys = () => Object.keys(S.f || {}).filter((k) => /^ap[qnuvx]_|^apid_|^apAdd$|^apV$|^apSplit$|^f_apNote$/.test(k));
  function apSave() { clearTimeout(S._as); S._as = setTimeout(() => { const o = S.openPO; if (!o) return; const v = {}; apKeys().forEach((k) => (v[k] = S.f[k])); lsSet("dr:ap:" + o, Object.keys(v).length ? { v, at: nowIso() } : null); const e = document.getElementById("apDraftSt"); if (e) e.textContent = "Changes kept as draft"; }, 600); }
  ACT.apDraftSave = () => { apSave(); toast("Your changes are kept — come back any time to approve."); };
  ACT.poNew = async () => { if (!canOrder()) return;
    S.f = { po: { vendor: "", date: tomorrow(), lines: [{ item: "", qty: "" }], note: "" } };
    const d = await loadDraft(null); if (d) { S.f.po = d.po; S.f.draftAt = d.at; S.f.draftRestored = true; if (!S.f.po.date || S.f.po.date < todayStr()) S.f.po.date = tomorrow(); }
    openModal(poForm); };
  ACT.poEdit = async (el) => { const o = S.gro.orders[el.dataset.id]; S.f = { po: { editId: o.id, vendor: o.vendor, date: o.deliverOn, note: o.note || "", lines: o.lines.map((l) => ({ item: l.id, qty: l.qty, have: l.stockNow, unit: l.unit })) } };
    const d = await loadDraft(o.id); if (d) { S.f.po = d.po; S.f.draftAt = d.at; S.f.draftRestored = true; } openModal(poForm); };
  function poForm() {
    const p = S.f.po; const vs = activeVendors(); const mgr = canManage();
    const lines = p.lines.map((l, i) => {
      if (l.item === "__new") { const sim = similarItems(l.nname || "");
        return `<tr><td colspan="3"><div class="row" style="gap:6px;flex-wrap:wrap"><input data-po="nname" data-i="${i}" value="${esc(l.nname || "")}" placeholder="New item name" style="flex:2;min-width:140px"><select data-po="nunit" data-i="${i}" style="flex:1;min-width:70px">${UNITS.map((u) => `<option ${u === (l.nunit || "kg") ? "selected" : ""}>${u}</option>`).join("")}</select><select data-po="ncat" data-i="${i}" style="flex:1;min-width:110px">${CAT_LIST().map(([k, n]) => `<option value="${k}" ${k === (l.ncat || "O") ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
          ${sim.length ? `<div class="small" style="margin-top:4px">Similar items already in the list — use one of these if it's the same thing: ${sim.map((x) => `<button type="button" class="btn sm ghost" data-act="pickItem" data-ctx="po" data-i="${i}" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join(" ")}</div><label class="small" style="display:inline-flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" data-po="sure" data-i="${i}" ${l.sure ? "checked" : ""}> It's a different item — add it as new</label>` : `<div class="tiny muted">New item — added to the list when the order is sent.</div>`}
          <div><a href="#" class="tiny" data-act="poBackToList" data-i="${i}">Search the list instead</a></div></td>
          <td style="width:84px"><input data-po="have" data-i="${i}" type="number" step="0.01" min="0" value="${esc(l.have ?? "")}" style="width:100%" placeholder="Have now"></td><td style="width:84px"><input data-po="qty" data-i="${i}" type="number" step="0.01" min="0" value="${esc(l.qty)}" style="width:100%" placeholder="Order"></td>${mgr ? `<td class="r small muted">vendor sets price</td>` : ""}<td><button class="btn sm ghost" data-act="poDelLine" data-i="${i}" aria-label="Remove">✕</button></td></tr>`; }
      if (!l.item) return `<tr><td colspan="${mgr ? 6 : 5}">${pickBox("po", i)}</td><td><button class="btn sm ghost" data-act="poDelLine" data-i="${i}" aria-label="Remove">✕</button></td></tr>`;
      const it = item(l.item); const pr = p.vendor ? priceFor(p.vendor, l.item) : { price: (it && it.per) || 0, src: "target" }; const amt = (+l.qty || 0) * pr.price;
      return `<tr><td colspan="2"><b>${esc(it ? it.name : l.item)}</b> <a href="#" class="tiny" data-act="poBackToList" data-i="${i}">change</a>${it ? lastLine(it.id, p.vendor) : ""}</td><td class="small">${it ? `<select data-po="unit" data-i="${i}" aria-label="Unit" style="min-width:70px">${unitOpts(l.unit || it.unit)}</select>` : ""}</td>
        <td style="width:84px"><input data-po="have" data-i="${i}" type="number" step="0.01" min="0" value="${esc(l.have ?? "")}" style="width:100%" placeholder="Have now"></td><td style="width:84px"><input data-po="qty" data-i="${i}" type="number" step="0.01" min="0" value="${esc(l.qty)}" style="width:100%" placeholder="Order"></td>
        ${mgr ? `<td class="r num small">${pr.price ? RM(pr.price) : "—"}${pr.src === "target" && pr.price ? '<div class="tiny muted">target</div>' : ""}${amt ? `<div class="tiny">${RM(amt)}</div>` : ""}</td>` : ""}<td><button class="btn sm ghost" data-act="poDelLine" data-i="${i}" aria-label="Remove">✕</button></td></tr>`; }).join("");
    const est = p.lines.reduce((n, l) => n + (l.item && l.item !== "__new" ? (+l.qty || 0) * (p.vendor ? priceFor(p.vendor, l.item).price : (item(l.item) || {}).per || 0) : 0), 0);
    const v = S.gro.vendors[p.vendor];
    return `<div class="row between"><h2>${p.editId ? "Change order" : "New grocery order"}</h2><button class="btn ghost" data-act="close" aria-label="Close">✕</button></div>
    ${vs.length || !mgr ? "" : `<div class="banner bad"><div><b class="t">No vendors yet</b><span class="small">Vendors register on the website as "Vendor / Supplier" and the owner approves them in the Vendors tab.</span></div></div>`}
    <div class="form">${!mgr ? "" : `<label class="fld"><span>Vendor <b class="req">*</b></span><select data-po="vendor"><option value="">Choose vendor…</option>${vs.map((x) => `<option value="${esc(x.uid)}" ${x.uid === p.vendor ? "selected" : ""}>${esc(x.bizName || x.name)}${x.supplies ? " — " + esc(x.supplies) : ""}</option>`).join("")}</select>${v ? `<span class="tiny muted">Payment terms: ${esc(VD().termName(v.terms))}</span>` : ""}</label>`}
    <label class="fld"><span>Deliver on <b class="req">*</b></span><input type="date" data-po="date" value="${esc(p.date)}" min="${todayStr()}"></label></div>
    <div class="tw"><table class="t"><thead><tr><th colspan="2">Item</th><th>Unit</th><th>Stock now <b class="req">*</b></th><th>Order qty</th>${mgr ? '<th class="r">Price / unit</th>' : ""}<th></th></tr></thead><tbody>${lines}</tbody></table></div>
    <div class="row between" style="flex-wrap:wrap;gap:6px"><button class="btn sm" data-act="poAddLine">+ Add item</button><span class="tiny muted"><b>Stock now</b> = how much of that item you have in the kitchen right now (0 if none). Only the items you're ordering need checking.</span></div>
    <label class="fld full"><span>Note (optional)</span><input data-po="note" value="${esc(p.note)}" placeholder="e.g. deliver before 9am, call when outside"></label>
    <div class="row between">${mgr ? `<b>Estimated total ${RM(est)}</b>` : "<span></span>"}<span class="tiny muted">${mgr ? "As owner, your order goes straight to the vendor." : "The owner approves it first, then it's sent to the vendor."}</span></div>
    ${S.f.draftRestored ? `<div class="banner info"><div><b class="t">Draft restored</b><span class="small">Saved ${fmtDT(S.f.draftAt)}. Carry on where you left off.</span></div><button class="btn sm ghost" data-act="poDraftDiscard">Start fresh</button></div>` : ""}
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><button class="btn gold" data-act="poSend" ${S.busy ? "disabled" : ""}>${mgr ? "Send order to vendor" : p.editId ? "Send again for approval" : "Submit for approval"}</button><button class="btn" data-act="poDraftSave">💾 Save draft</button><button class="btn ghost" data-act="close">Close</button><span class="tiny muted" id="poDraftSt">${S.f.draftAt ? "Draft saved " + fmtDT(S.f.draftAt) : "Autosaves as you type"}</span></div>`;
  }
  document.addEventListener("change", (e) => { const t = e.target; if (!t.dataset || !t.dataset.po || !S.f.po) return; const p = S.f.po;
    if (t.dataset.po === "vendor") p.vendor = t.value; else if (t.dataset.po === "date") p.date = t.value; else if (t.dataset.po === "note") p.note = t.value;
    else { const l = p.lines[+t.dataset.i]; if (l) l[t.dataset.po] = t.type === "checkbox" ? t.checked : t.value; }
    if (modalRender && !["qty", "have", "note", "sure"].includes(t.dataset.po)) drawModal(); });
  document.addEventListener("input", (e) => { const t = e.target; if (!t.dataset || !S.f.po) return; if (t.dataset.po === "note") S.f.po.note = t.value; if (["qty", "nname", "have"].includes(t.dataset.po)) { const l = S.f.po.lines[+t.dataset.i]; if (l) l[t.dataset.po] = t.value; } });
  ACT.poAddLine = () => { S.f.po.lines.push({ item: "", qty: "" }); drawModal(); setTimeout(() => { const ins = document.querySelectorAll('[data-pick="po"]'); if (ins.length) ins[ins.length - 1].focus(); }, 0); };
  ACT.poDelLine = (el) => { S.f.po.lines.splice(+el.dataset.i, 1); if (!S.f.po.lines.length) S.f.po.lines.push({ item: "", qty: "" }); drawModal(); autosave(); };
  ACT.poBackToList = (el) => { const l = S.f.po.lines[+el.dataset.i]; if (l) { l.item = ""; delete l.nname; } drawModal(); };
  async function addItems(newOnes) { if (!newOnes.length) return; const cur = await S.db.doc("cat/items").get(); const d = cur.exists ? cur.data() : {}; const rows = (d.items || []).concat(newOnes.map((it) => [it.id, it.name, it.unit, 1, it.packPrice == null ? null : it.packPrice, "", it.cat]));
    await S.db.doc("cat/items").update({ items: rows }); newOnes.forEach((it) => S.gro.items.push({ ...it, per: it.packPrice || null, last: null })); }
  ACT.poSend = async () => { const p = S.f.po; if (canManage() && !p.vendor) return toast("Choose the vendor."); if (!canManage()) p.vendor = (p.editId && S.gro.orders[p.editId].vendor) || ""; if (!p.date) return toast("Choose the delivery date.");
    const fresh = []; const lines = [];
    for (const l of p.lines) { if (!l.item) continue; if (!(+l.qty > 0)) return toast("Enter a quantity for every item, or remove the row.");
      if (l.have === undefined || l.have === null || String(l.have).trim() === "" || isNaN(+l.have) || +l.have < 0) { const nm = l.item === "__new" ? l.nname : (item(l.item) || {}).name; return toast(`Check the stock first: how much ${nm || "of each item"} do you have now? (0 if none)`); }
      if (l.item === "__new") { const name = String(l.nname || "").trim().replace(/\s+/g, " "); if (!name) return toast("Type the name of the new item, or remove that row.");
        const same = S.gro.items.find((i) => squash(i.name) === squash(name)); if (same) { lines.push({ id: same.id, name: same.name, unit: same.unit, qty: r2(l.qty), stockNow: r2(l.have), price: vendorPrice(p.vendor, same.id) }); continue; }
        if (similarItems(name).length && !l.sure) return toast(`“${name}” looks like an item already in the list. Pick it, or tick “It's a different item”.`);
        const it = { id: "c" + Date.now().toString(36) + fresh.length, name: name.replace(/\b\w/g, (c) => c.toUpperCase()), unit: l.nunit || "kg", cat: l.ncat || "O", packQty: 1, packPrice: null }; fresh.push(it);
        lines.push({ id: it.id, name: it.name, unit: it.unit, qty: r2(l.qty), stockNow: r2(l.have), price: 0 }); continue; }
      const it = item(l.item); lines.push({ id: l.item, name: it.name, unit: l.unit || it.unit, qty: r2(l.qty), stockNow: r2(l.have), price: vendorPrice(p.vendor, l.item) }); }
    if (!lines.length) return toast("Add at least one item with a quantity.");
    if (new Set(lines.map((l) => l.id)).size !== lines.length) return toast("The same item is in the order twice — put it on one row.");
    const v = S.gro.vendors[p.vendor] || {}; const mgr = canManage(); const who = me().name || (S.me && S.me.name) || "";
    const id = p.editId || `${p.date.replace(/-/g, "")}-${rid(4)}`; const old = p.editId ? S.gro.orders[p.editId] : null;
    const action = mgr ? (old ? "Order changed and sent to vendor" : "Order sent to vendor") : old ? "Order changed and sent again for approval" : "Order submitted for approval";
    const d = { ...(old || {}), no: old ? old.no : "PO-" + id.slice(2), vendor: p.vendor || null, vendorName: p.vendor ? vName(p.vendor) : "", by: old ? old.by : S.uid, byName: old ? old.byName : who, deliverOn: p.date, createdAt: old ? old.createdAt : nowIso(), updatedAt: nowIso(),
      status: mgr ? "sent" : "review", terms: p.vendor ? v.terms || "COD" : null, lines, estTotal: poTotal(lines), note: (p.note || "").trim(), history: [...((old && old.history) || []), { at: nowIso(), who, action }] };
    delete d.id; if (mgr) d.approval = { by: S.uid, byName: who, at: nowIso(), auto: true };
    S.busy = true; drawModal();
    try { await addItems(fresh); await S.db.doc("po/" + id).set(d); S.gro.orders[id] = { id, ...d };
      try { const s0 = stockOf(); const items = { ...(s0.items || {}) }; const at = nowIso(); lines.forEach((l) => { items[l.id] = { ...withOut(items[l.id], l.stockNow, at), countedFor: d.no }; });
        await S.db.doc("stock/current").update({ items }); S.gro.stock = { ...s0, items }; } catch (_) { toast("Order saved, but the stock couldn't be updated."); }
      window.__drLog(action, { detail: `${d.no} · ${d.vendorName} · deliver ${fmtD(d.deliverOn)} · ${RM(d.estTotal)}`, ref: ["po/" + id] });
      if (mgr) { notify(id, "new"); toast(`${d.no} sent to ${d.vendorName}`); } else { notify(id, "review"); toast(`${d.no} submitted for approval. The owner will choose the vendor and approve it.`); }
      clearDraft(p.editId || null); S.f = {}; S.openPO = id; openModal(poView); }
    catch (e) { toast(writeErr(e)); } finally { S.busy = false; render(); } };

  /* ---- order detail ---- */
  ACT.poOpen = (el) => { S.openPO = el.dataset.id; S.f = {}; const o = S.gro.orders[S.openPO]; const d = o && o.status === "review" && canManage() ? lsGet("dr:ap:" + S.openPO) : null; if (d && d.v) { Object.assign(S.f, d.v); S.f.apRestored = d.at; } openModal(poView); };
  function poView() {
    const o = S.gro.orders[S.openPO]; if (!o) return `<p>Order not found.</p>`; if (S.f.apConfirm && o.status === "review" && canManage()) return confirmView(o); const sup = o.supply; const st = o.status; const mgr = canManage(); const can = canOrder();
    const editing = mgr && st === "review";
    const byId = {}; (sup ? sup.lines : []).forEach((l) => (byId[l.id || l.name] = l));
    const rows = o.lines.map((l, i) => { const s = byId[l.id]; const dq = s ? s.qty : null, dp = s ? s.price : null; const diff = s ? r2(dq) !== r2(l.qty) || (s.unit && s.unit !== l.unit) || (l.price > 0 && r2(dp) !== r2(l.price)) : !!sup;
      const have = l.stockNow != null ? `<div class="tiny muted">had ${l.stockNow} ${esc(l.unit)} when ordered</div>` : "";
      const un = editing && S.f["apu_" + i] !== undefined ? S.f["apu_" + i] : l.unit;
      const q = editing ? `<input type="number" min="0" step="0.01" data-apq="${i}" value="${esc(S.f["apq_" + i] !== undefined ? S.f["apq_" + i] : l.qty)}" style="width:80px"> <select data-apu="${i}" aria-label="Unit">${unitOpts(un)}</select>` : `${l.qty} ${esc(l.unit)}`;
      const lv = S.f["apv_" + i] || (S.f.apV !== undefined ? S.f.apV : o.vendor) || "";
      if (editing && S.f["apx_" + i]) return `<tr style="opacity:.55"><td><s>${esc(S.f["apn_" + i] !== undefined ? S.f["apn_" + i] : l.name)}</s> <span class="chip">removed</span></td><td class="r" colspan="${sup ? 5 : 3}"><button type="button" class="btn sm ghost" data-act="apUndo" data-i="${i}">↺ Undo</button></td></tr>`;
      const nm = editing ? `<div class="row" style="gap:6px;flex-wrap:nowrap;align-items:center"><input data-apn="${i}" value="${esc(S.f["apn_" + i] !== undefined ? S.f["apn_" + i] : l.name)}" style="flex:1;min-width:0;font-weight:600" aria-label="Item name" autocomplete="off"><button type="button" class="btn sm ghost" data-act="apRemove" data-i="${i}" title="Remove this item from the order" aria-label="Remove ${esc(l.name)}" style="color:var(--bad,#c0392b);padding:2px 8px">✕</button></div><div class="ap-sug" data-sug="${i}" style="display:flex;flex-direction:column;gap:2px;margin-top:2px"></div>${S.f["apid_" + i] ? `<div class="tiny" style="color:var(--ok,#1e8e3e)">✓ Swapped to an item from the list</div>` : ""}${S.f.apSplit ? `<select data-apvl="${i}" style="width:100%;margin-top:4px" aria-label="Vendor for this item"><option value="">Vendor…</option>${activeVendors().map((x) => `<option value="${esc(x.uid)}" ${x.uid === lv ? "selected" : ""}>${esc(x.bizName || x.name)}${priceFor(x.uid, l.id).src === "vendor" ? " · RM " + priceFor(x.uid, l.id).price.toFixed(2) : ""}</option>`).join("")}</select>` : ""}` : esc(l.name);
      if (!mgr) return `<tr${diff ? ' style="background:var(--bad-soft,#fde8e6)"' : ""}><td>${esc(l.name)}${have}</td><td class="r num">${q}</td>${sup ? `<td class="r num"><b>${dq == null ? 0 : dq}</b> ${esc(s && s.unit ? s.unit : l.unit)}</td>` : ""}</tr>`;
      return `<tr${diff ? ' style="background:var(--bad-soft,#fde8e6)"' : ""}><td>${nm}${have}${editing ? lastLine(S.f["apid_" + i] || l.id, o.vendor) : ""}</td><td class="r num" style="white-space:nowrap">${q}</td><td class="r num">${l.price ? RM(l.price) : "—"}</td>${sup ? `<td class="r num"><b>${dq == null ? 0 : dq}</b>${s && s.unit && s.unit !== l.unit ? " " + esc(s.unit) : ""}</td><td class="r num">${dp == null ? "—" : RM(dp)}${s && s.unit && s.unit !== l.unit ? "/" + esc(s.unit) : ""}</td><td class="r num">${s ? RM(dq * dp) : RM(0)}</td>` : `<td class="r num">${RM(l.qty * l.price)}</td>`}</tr>`; }).join("");
    const extra = sup ? sup.lines.filter((l) => !o.lines.some((x) => x.id === l.id)).map((l) => mgr ? `<tr style="background:var(--bad-soft,#fde8e6)"><td>${esc(l.name)} <span class="chip">added by vendor</span></td><td class="r">—</td><td class="r">—</td><td class="r num"><b>${l.qty}</b> ${esc(l.unit || "")}</td><td class="r num">${RM(l.price)}</td><td class="r num">${RM(l.qty * l.price)}</td></tr>` : `<tr style="background:var(--bad-soft,#fde8e6)"><td>${esc(l.name)} <span class="chip">added by vendor</span></td><td class="r">—</td><td class="r num"><b>${l.qty}</b> ${esc(l.unit || "")}</td></tr>`).join("") : "";
    const pay = o.payment; const ap = o.approval;
    return `<div class="row between"><div><h2>${esc(o.no)}</h2><p class="small muted">${esc(vLabel(o))} · deliver ${fmtD(o.deliverOn)} · ordered by ${esc(o.byName || "")} on ${fmtDT(o.createdAt)} · terms ${esc(VD().termName(termsOf(o)))}</p></div><div class="row">${stChip(st)}<button class="btn ghost" data-act="close" aria-label="Close">✕</button></div></div>
    ${st === "review" && !mgr ? `<div class="banner info"><div><b class="t">Waiting for the owner to approve</b><span class="small">The owner chooses the vendor and approves it; only then is it sent to the vendor. You'll get an email.</span></div></div>` : ""}
    ${st === "rejected" ? `<div class="banner bad"><div><b class="t">Returned by ${esc((ap && ap.byName) || "the owner")}</b><span class="small">${esc((ap && ap.note) || "")}</span></div></div>` : ""}
    ${ap && !ap.auto && st !== "rejected" ? `<p class="small">Approved by <b>${esc(ap.byName || "")}</b> · ${fmtDT(ap.at)}${ap.note ? ` · “${esc(ap.note)}”` : ""}</p>` : ""}
    ${sup && sup.changed ? `<div class="banner bad"><div><b class="t">Vendor changed the items, quantities or prices</b><span class="small">Rows in red differ from what was ordered. ${mgr ? "Check the receipt before confirming." : "Check the items before confirming."}</span></div></div>` : ""}
    ${!mgr ? `<div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Ordered</th>${sup ? '<th class="r">Delivered</th>' : ""}</tr></thead><tbody>${rows}${extra}</tbody></table></div>` : `<div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Ordered</th><th class="r">Price</th>${sup ? '<th class="r">Delivered</th><th class="r">Vendor price</th><th class="r">Amount</th>' : '<th class="r">Amount</th>'}</tr></thead><tbody>${rows}${extra}${editing ? addRowsHtml(o) : ""}</tbody>
    <tfoot>${sup && sup.transport > 0 ? `<tr><td colspan="5" class="r">🚚 Transportation cost</td><td class="r num">${RM(sup.transport)}</td></tr>` : ""}<tr><td colspan="${sup ? 5 : 3}" class="r"><b>${sup ? "Delivered total" : "Estimated total"}</b></td><td class="r num"><b>${RM(sup ? sup.total : editing ? o.lines.reduce((n, l, i) => (S.f["apx_" + i] ? n : n + r2(S.f["apq_" + i] !== undefined ? S.f["apq_" + i] : l.qty) * (l.price || 0)), 0) + (S.f.apAdd || []).reduce((n, a) => { const vu = S.f.apSplit ? a.v || S.f.apV || o.vendor : S.f.apV !== undefined ? S.f.apV : o.vendor; return n + (a.id && vu ? r2(a.q) * vendorPrice(vu, a.id) : 0); }, 0) : o.estTotal)}</b></td></tr>${sup ? `<tr><td colspan="5" class="r small muted">Ordered (estimate)</td><td class="r num small muted">${RM(o.estTotal)}</td></tr>` : ""}</tfoot></table></div>`}
    ${o.note ? `<p class="small"><b>Note:</b> ${esc(o.note)}</p>` : ""}
    ${editing ? `<div class="card" style="gap:8px"><h3>Approve this order</h3>${(() => { const vs = activeVendors(); const cur = S.f.apV !== undefined ? S.f.apV : o.vendor || ""; return vs.length ? `<label class="fld"><span>Vendor <b class="req">*</b></span><select data-apv="1"><option value="">Choose vendor…</option>${vs.map((x) => `<option value="${esc(x.uid)}" ${x.uid === cur ? "selected" : ""}>${esc(x.bizName || x.name)}${x.supplies ? " — " + esc(x.supplies) : ""}</option>`).join("")}</select>${cur ? `<span class="tiny muted">Terms ${esc(VD().termName((S.gro.vendors[cur] || {}).terms))} · estimated with this vendor's prices: <b>${RM(o.lines.reduce((n, l, i) => n + (+(S.f["apq_" + i] !== undefined ? S.f["apq_" + i] : l.qty) || 0) * priceFor(cur, l.id).price, 0))}</b></span>` : ""}</label>` : `<div class="banner bad"><div><b class="t">No approved vendors yet</b><span class="small">Approve a vendor in the Vendors tab first.</span></div></div>`; })()}${activeVendors().length > 1 ? `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-apsplit="1" ${S.f.apSplit ? "checked" : ""}> Split between vendors — choose a vendor for each item (each vendor gets its own order and email)</label>` : ""}<p class="small muted">You can change quantities, names and units above (0 removes the item). You'll see a summary to confirm before anything is sent.</p>${inp("f_apNote", "Note (optional for approve, required to return)", "", { ph: "e.g. reduce ayam, we still have stock" })}<div class="row" style="gap:8px;flex-wrap:wrap">${S.f.apRestored ? `<span class="chip info">Your earlier changes restored (${fmtDT(S.f.apRestored)})</span>` : ""}<button class="btn gold" data-act="poApprove">Review & approve →</button><button class="btn" data-act="apDraftSave">💾 Save draft</button><span class="tiny muted" id="apDraftSt">Changes autosave</span><button class="btn danger" data-act="poReject">Return to ${esc((o.byName || "orderer").split(" ")[0])}</button></div></div>` : ""}
    ${can && !mgr && o.by === S.uid && ["review", "rejected"].includes(st) ? `<div class="row" style="gap:8px"><button class="btn ${st === "rejected" ? "gold" : ""}" data-act="poEdit" data-id="${esc(o.id)}">Change order</button></div>` : ""}
    ${sup ? `<div class="card" style="background:var(--sunk);gap:6px"><h3>Vendor's delivery record</h3><p class="small">Recorded ${fmtDT(sup.at)}${sup.note ? ` · “${esc(sup.note)}”` : ""}</p>
      ${(sup.photos || []).length ? `<div class="small"><b>📦 Delivery photos</b></div><div style="display:flex;flex-wrap:wrap;gap:6px">${sup.photos.map((f, k) => `<button class="btn sm" data-act="viewFile" data-id="${esc(f.id)}" data-name="Delivery photo ${k + 1}" data-type="${esc(f.type || "")}">Photo ${k + 1}</button>`).join("")}</div>` : ""}
      ${mgr ? (() => { const rs = sup.receipts || (sup.receipt ? [sup.receipt] : []); return rs.length ? `<div class="small"><b>🧾 Receipts</b></div><div style="display:flex;flex-wrap:wrap;gap:6px">${rs.map((f, k) => `<button class="btn sm" data-act="viewFile" data-id="${esc(f.id)}" data-name="Receipt ${k + 1}" data-type="${esc(f.type || "")}">Receipt ${k + 1}</button>`).join("")}</div>` : '<span class="small muted">No receipt uploaded.</span>'; })() : ""}</div>` : ""}
    ${o.receive ? `<p class="small"><b>${o.receive.ok ? "Received" : "Problem reported"}</b> by ${esc(o.receive.byName || "")} · ${fmtDT(o.receive.at)}${o.receive.note ? ` · “${esc(o.receive.note)}”` : ""}${o.stockAdded ? " · added to stock" : ""}</p>` : ""}
    ${payable(o) && mgr ? `<div class="card" style="gap:6px"><div class="row between"><h3>Payment</h3>${payChip(o)}</div>${pay && pay.status === "paid" ? `<p class="small">${RM(pay.amount)} paid ${fmtD(pay.date)} by ${esc(pay.method || "")}${pay.ref ? ` · ref ${esc(pay.ref)}` : ""} · recorded by ${esc(pay.byName || "")}</p><div class="row" style="gap:8px"><button class="btn sm" data-act="viewFile" data-id="${esc(pay.receipt.id)}" data-name="Payment receipt ${esc(o.no)}" data-type="${esc(pay.receipt.type || "")}">View payment receipt</button></div>` : `<button class="btn gold sm" data-act="payOpen" data-id="${esc(o.id)}">Record payment</button>`}</div>` : ""}
    ${can && st === "delivered" ? `<div class="card" style="gap:8px"><h3>Check the delivery</h3>${inp("f_rcvNote", "Note (optional, required for a problem)", "", { ph: "e.g. 2kg cili padi short, ayam not fresh" })}<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn gold" data-act="poReceive" data-ok="1">Confirm received (adds to stock)</button><button class="btn danger" data-act="poReceive" data-ok="0">Report a problem</button></div></div>` : ""}
    ${can && st === "issue" ? `<div class="row"><button class="btn gold" data-act="poReceive" data-ok="1">Problem sorted — mark received</button></div>` : ""}
    ${can && ["review", "rejected", "sent", "accepted"].includes(st) && (mgr || o.by === S.uid) ? `<div class="card" style="gap:8px"><h3>Cancel this order</h3>${inp("f_cxNote", "Reason", "", { ph: "e.g. ordered by mistake" })}<div><button class="btn danger sm" data-act="poCancel">Cancel order</button>${mgr && ["sent", "accepted"].includes(st) ? ` <button class="btn sm ghost" data-act="poResend">Email vendor again</button>` : ""}</div></div>` : ""}
    ${can && st === "cancelled" && (mgr || o.by === S.uid) ? `<div class="card" style="gap:8px"><h3>Reopen this order</h3><p class="small muted">Puts it back to <b>Waiting for owner approval</b> with the same items, so it can be checked, changed if needed, and approved again before anything goes to a vendor.${o.cancelled && o.cancelled.note ? ` Cancelled because: “${esc(o.cancelled.note)}”.` : ""}</p><div class="form">${inp("f_roDate", "Deliver on", o.deliverOn >= tomorrow() ? o.deliverOn : tomorrow(), { type: "date", attrs: `min="${todayStr()}"` })}${inp("f_roNote", "Note (optional)", "", { ph: "e.g. ordered again after all" })}</div><div><button class="btn gold sm" data-act="poReopen">↺ Reopen for approval</button></div></div>` : ""}
    <details ${st === "review" || st === "rejected" ? "open" : ""}><summary class="small">History</summary>${(o.history || []).slice().reverse().map((h) => `<div class="small">${fmtDT(h.at)} · <b>${esc(h.action)}</b>${h.who ? ` · ${esc(h.who)}` : ""}${h.note ? ` — “${esc(h.note)}”` : ""}</div>`).join("")}</details>`;
  }
  const unitOpts = (cur) => [...new Set([...UNITS, cur].filter(Boolean))].map((u) => `<option ${u === cur ? "selected" : ""}>${esc(u)}</option>`).join("");
  document.addEventListener("input", (e) => { const t = e.target; if (!t.dataset) return; if (t.dataset.apq !== undefined) S.f["apq_" + t.dataset.apq] = t.value; if (t.dataset.apn !== undefined) { const i = t.dataset.apn; S.f["apn_" + i] = t.value; const box = t.closest("td") && t.closest("td").querySelector(`[data-sug="${i}"]`); if (box) box.innerHTML = apSugHtml(i, t.value); } });
  function apSugHtml(i, q) { const o = S.gro.orders[S.openPO]; if (!o || !o.lines[i]) return ""; const cur = S.f["apid_" + i] || o.lines[i].id; const v = String(q || "").trim(); if (norm(v).length < 2) return "";
    const hits = findItems(v).filter((x) => x.id !== cur).slice(0, 8); const curIt = item(cur);
    let h = hits.map((x) => `<button type="button" class="btn sm ghost" style="justify-content:flex-start;text-align:left" data-act="apPick" data-i="${i}" data-id="${esc(x.id)}">${esc(x.name)} <span class="tiny muted">· ${esc(x.unit)} · ${esc(CATN[x.cat] || "")}</span></button>`).join("");
    if (!hits.length) h = `<span class="tiny muted">No other item called “${esc(v)}”. Keep typing to rename ${esc((curIt && curIt.name) || "this item")} in the list.</span>`;
    else h = `<span class="tiny muted">Use an item from the list, or keep typing to rename this one:</span>` + h;
    return h; }
  ACT.apPick = (el) => { const i = +el.dataset.i; const o = S.gro.orders[S.openPO]; const it = item(el.dataset.id); if (!it) return;
    if (o.lines.some((l, k) => k !== i && !S.f["apx_" + k] && (S.f["apid_" + k] || l.id) === it.id) || (S.f.apAdd || []).some((a) => a.id === it.id)) return toast("That item is already in this order — change its quantity instead.");
    if (it.id === o.lines[i].id) { delete S.f["apid_" + i]; } else S.f["apid_" + i] = it.id; S.f["apn_" + i] = it.name; S.f["apu_" + i] = it.unit; apSave(); drawModal(); };
  ACT.apRemove = (el) => { const i = +el.dataset.i; const o = S.gro.orders[S.openPO]; const left = o.lines.filter((_, k) => k !== i && !S.f["apx_" + k]).length + (S.f.apAdd || []).filter((a) => a.id).length; if (!left) return toast("That's the last item — return or cancel the order instead.");
    S.f["apx_" + i] = true; apSave(); drawModal(); };
  ACT.apUndo = (el) => { delete S.f["apx_" + el.dataset.i]; apSave(); drawModal(); };
  /* owner adds items while approving */
  function addRowsHtml(o) { const adds = S.f.apAdd || []; const def = S.f.apV !== undefined ? S.f.apV : o.vendor || "";
    const rows = adds.map((a, k) => { const it = a.id ? item(a.id) : a.nw ? { id: a.nw.id, name: a.nw.name, unit: a.u || "kg", isNew: true } : null;
      if (!it) return `<tr><td colspan="4"><div class="row" style="gap:6px;flex-wrap:nowrap;align-items:center"><input data-apadd="${k}" placeholder="Type to search, e.g. kicap" autocomplete="off" style="flex:1;min-width:0"><button type="button" class="btn sm ghost" data-act="apAddDel" data-k="${k}" aria-label="Remove this row" style="color:var(--bad,#c0392b);padding:2px 8px">✕</button></div><div data-addsug="${k}" style="display:flex;flex-direction:column;gap:2px;margin-top:4px"></div></td></tr>`;
      const vu = S.f.apSplit ? a.v || def : def; const pr = vu ? vendorPrice(vu, it.id) : 0; const q = r2(a.q);
      return `<tr style="background:var(--ok-soft,#e8f5ec)"><td><div class="row" style="gap:6px;flex-wrap:nowrap;align-items:center"><b style="flex:1">${esc(it.name)}</b> <span class="chip ok">${it.isNew ? "new item" : "added"}</span><button type="button" class="btn sm ghost" data-act="apAddDel" data-k="${k}" aria-label="Remove ${esc(it.name)}" style="color:var(--bad,#c0392b);padding:2px 8px">✕</button></div>${S.f.apSplit ? `<select data-apavl="${k}" style="width:100%;margin-top:4px" aria-label="Vendor for this item"><option value="">Vendor…</option>${activeVendors().map((x) => `<option value="${esc(x.uid)}" ${x.uid === (a.v || def) ? "selected" : ""}>${esc(x.bizName || x.name)}</option>`).join("")}</select>` : ""}${it.isNew ? "" : lastLine(it.id, vu)}</td><td class="r num" style="white-space:nowrap"><input type="number" min="0" step="0.01" data-apaq="${k}" value="${esc(a.q ?? "")}" placeholder="Qty" style="width:80px"> <select data-apau="${k}" aria-label="Unit">${unitOpts(a.u || it.unit)}</select></td><td class="r num">${pr ? RM(pr) : "—"}</td><td class="r num">${RM(q * pr)}</td></tr>`; }).join("");
    return rows + `<tr><td colspan="4"><button type="button" class="btn sm" data-act="apAddRow">+ Add item</button></td></tr>`; }
  function addSugHtml(k, q) { const o = S.gro.orders[S.openPO]; const v = String(q || "").trim(); if (norm(v).length < 2) return "";
    const hits = findItems(v); const exact = hits.some((h) => squash(h.name) === squash(v));
    const nw = !exact && norm(v).length >= 3 ? `<button type="button" class="btn sm" style="justify-content:flex-start" data-act="apAddNew" data-k="${k}" data-q="${esc(v)}">➕ New item “${esc(v)}”${hits.length ? " (only if it's not in the list above)" : ""}</button>` : "";
    if (!hits.length) return `<span class="tiny muted">No item called “${esc(v)}”.</span>` + nw;
    return nw + hits.slice(0, 8).map((x) => `<button type="button" class="btn sm ghost" style="justify-content:flex-start;text-align:left" data-act="apAddPick" data-k="${k}" data-id="${esc(x.id)}">${esc(x.name)} <span class="tiny muted">· ${esc(x.unit)} · ${esc(CATN[x.cat] || "")}</span></button>`).join("") + ""; }
  ACT.apAddNew = (el) => { const k = +el.dataset.k; const q = el.dataset.q.trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    S.f.apAdd[k] = { nw: { id: "c" + Date.now().toString(36) + k, name: q, cat: "O" }, u: "kg", q: "" }; apSave(); drawModal(); setTimeout(() => { const x = document.querySelector(`[data-apaq="${k}"]`); if (x) x.focus(); }, 0); };
  const inOrder = (o, id, skipK) => o.lines.some((l, i) => !S.f["apx_" + i] && (S.f["apid_" + i] || l.id) === id) || (S.f.apAdd || []).some((a, k) => k !== skipK && a.id === id);
  ACT.apAddRow = () => { S.f.apAdd = [...(S.f.apAdd || []), {}]; drawModal(); setTimeout(() => { const el = document.querySelector(`[data-apadd="${S.f.apAdd.length - 1}"]`); if (el) el.focus(); }, 0); };
  ACT.apAddPick = (el) => { const k = +el.dataset.k; const o = S.gro.orders[S.openPO]; const it = item(el.dataset.id); if (!it) return;
    const back = o.lines.findIndex((l, i) => S.f["apx_" + i] && (S.f["apid_" + i] || l.id) === it.id);
    if (back >= 0) { delete S.f["apx_" + back]; S.f.apAdd.splice(k, 1); toast(`${it.name} was removed earlier — put back into the order.`); apSave(); return drawModal(); }
    if (inOrder(o, it.id, k)) return toast("That item is already in this order — change its quantity instead.");
    S.f.apAdd[k] = { id: it.id, u: it.unit, q: "" }; apSave(); drawModal(); setTimeout(() => { const q = document.querySelector(`[data-apaq="${k}"]`); if (q) q.focus(); }, 0); };
  ACT.apAddDel = (el) => { S.f.apAdd.splice(+el.dataset.k, 1); apSave(); drawModal(); };
  document.addEventListener("input", (e) => { const t = e.target; if (!t.dataset) return;
    if (t.dataset.apadd !== undefined) { const box = t.closest("td").querySelector(`[data-addsug="${t.dataset.apadd}"]`); if (box) box.innerHTML = addSugHtml(+t.dataset.apadd, t.value); }
    if (t.dataset.apaq !== undefined && S.f.apAdd && S.f.apAdd[+t.dataset.apaq]) { S.f.apAdd[+t.dataset.apaq].q = t.value; apSave(); } });
  document.addEventListener("change", (e) => { const t = e.target; if (!t.dataset || !S.f.apAdd) return;
    if (t.dataset.apau !== undefined && S.f.apAdd[+t.dataset.apau]) { S.f.apAdd[+t.dataset.apau].u = t.value; apSave(); }
    if (t.dataset.apavl !== undefined && S.f.apAdd[+t.dataset.apavl]) { S.f.apAdd[+t.dataset.apavl].v = t.value; apSave(); setTimeout(drawModal, 0); }
    if (t.dataset.apaq !== undefined) setTimeout(drawModal, 0); });
  document.addEventListener("change", (e) => { const t = e.target; if (!t.dataset) return; if (t.dataset.apu !== undefined) S.f["apu_" + t.dataset.apu] = t.value;
    if (t.dataset.apvl !== undefined) { S.f["apv_" + t.dataset.apvl] = t.value; apSave(); }
    if (t.dataset.apsplit) { S.f.apSplit = t.checked; apSave(); drawModal(); } });
  // rename / change unit of catalogue items (same item id, so history and stock stay linked)
  async function patchItems(patches) { const ids = Object.keys(patches); if (!ids.length) return;
    for (const id of ids) { const p = patches[id]; if (p.name) { const dup = S.gro.items.find((x) => x.id !== id && squash(x.name) === squash(p.name) && !(patches[x.id] && patches[x.id].name)); if (dup) throw new Error(`“${p.name}” is already in the item list. Use that item instead.`); } }
    const cur = await S.db.doc("cat/items").get(); const rows = ((cur.exists ? cur.data() : {}).items || []).map((r) => { if (!Array.isArray(r) || !patches[r[0]]) return r; const p = patches[r[0]]; const x = r.slice();
      if (p.name) x[1] = p.name; if (p.unit) x[2] = p.unit; if (p.cat) x[6] = p.cat; if (p.packPrice !== undefined) { x[3] = 1; x[4] = p.packPrice; } return x; });
    await S.db.doc("cat/items").update({ items: rows }); S.gro.items = parseItems(rows); }
  document.addEventListener("change", (e) => { const t = e.target; if (t.dataset && t.dataset.apv) { S.f.apV = t.value; drawModal(); } });
  async function poUpdate(id, patch, logAction, event) {
    const o = S.gro.orders[id]; const hist = [...(o.history || []), { at: nowIso(), who: me().name || "", action: logAction, note: patch._note || "" }]; delete patch._note;
    await S.db.doc("po/" + id).update({ ...patch, history: hist, updatedAt: nowIso() }); Object.assign(o, patch, { history: hist }); window.__drLog(logAction, { detail: `${o.no} · ${o.vendorName}`, ref: ["po/" + id] }); if (event) notify(id, event);
  }
  // build what will be sent: one purchase order per vendor
  function apPlan(o) { const def = S.f.apV !== undefined ? S.f.apV : o.vendor || ""; const patches = {}; const renamed = []; const groups = {}; const merged = []; const fresh = [];
    const placed = {}; // item id -> line object already in a group
    const byName = (nm, notId) => { const k = squash(nm); const f = fresh.find((x) => squash(x.name) === k); if (f) return f;
      const pid = Object.keys(patches).find((id) => id !== notId && patches[id].name && squash(patches[id].name) === k); if (pid) return { ...item(pid), name: patches[pid].name };
      return S.gro.items.find((x) => x.id !== notId && squash(x.name) === k && !(patches[x.id] && patches[x.id].name)); };
    const put = (vu, line) => { const was = placed[line.id];
      if (was) { if (was.unit !== line.unit) return `${line.name} is in the order twice with different units (${was.unit} and ${line.unit}). Use one unit, or remove one.`;
        was.qty = r2(was.qty + line.qty); merged.push(`${line.name} (${was.qty} ${was.unit})`); return null; }
      line.price = vendorPrice(vu, line.id); (groups[vu] = groups[vu] || []).push(line); placed[line.id] = line; return null; };
    for (let i = 0; i < o.lines.length; i++) { if (S.f["apx_" + i]) continue; const l0 = o.lines[i]; const sw = S.f["apid_" + i] && item(S.f["apid_" + i]); let l = sw ? { ...l0, id: sw.id, name: sw.name, unit: sw.unit } : { ...l0 };
      const nm = String(S.f["apn_" + i] !== undefined ? S.f["apn_" + i] : l.name).trim().replace(/\s+/g, " "); let un = S.f["apu_" + i] !== undefined ? S.f["apu_" + i] : l.unit;
      if (!nm) return { error: "An item name is empty." };
      if (squash(nm) !== squash(l.name)) { const ex = byName(nm, l.id);
        if (ex) { renamed.push(`${l.name} → uses existing “${ex.name}”`); if (S.f["apu_" + i] === undefined || un === l.unit) un = ex.unit; l = { ...l, id: ex.id, name: ex.name }; }
        else { patches[l.id] = { ...(patches[l.id] || {}), name: nm }; renamed.push(`${l.name} → ${nm}`); l.name = nm; } }
      else if (nm !== l.name) { patches[l.id] = { ...(patches[l.id] || {}), name: nm }; l.name = nm; }
      const base = item(l.id); if (base && un !== base.unit && !patches[l.id]?.unit && un !== l0.unit) { patches[l.id] = { ...(patches[l.id] || {}), unit: un }; renamed.push(`${l.name} unit → ${un}`); }
      const qty = r2(S.f["apq_" + i] !== undefined ? S.f["apq_" + i] : l0.qty); if (!(qty > 0)) continue;
      const vu = S.f.apSplit ? S.f["apv_" + i] || def : def; if (!vu) return { error: S.f.apSplit ? `Choose a vendor for ${l.name}.` : "Choose the vendor." };
      const err = put(vu, { ...l, unit: un, qty }); if (err) return { error: err }; }
    for (const a of S.f.apAdd || []) { let it = a.id && item(a.id);
      if (!it && a.nw) { const name = String(a.nw.name || "").trim().replace(/\s+/g, " "); if (!name) continue; it = byName(name);
        if (!it) { it = { id: a.nw.id, name, unit: a.u || "kg", cat: a.nw.cat || "O", packQty: 1, packPrice: null }; fresh.push(it); } }
      if (!it) continue;
      const qty = r2(a.q); if (!(qty > 0)) return { error: `Enter the quantity for ${it.name}, or remove it.` };
      const vu = S.f.apSplit ? a.v || def : def; if (!vu) return { error: S.f.apSplit ? `Choose a vendor for ${it.name}.` : "Choose the vendor." };
      const sn = ((stockOf().items || {})[it.id] || {}).qty;
      const err = put(vu, { id: it.id, name: it.name, unit: a.u || it.unit, qty, ...(sn != null ? { stockNow: r2(sn) } : {}), addedBy: "owner" }); if (err) return { error: err }; }
    const list = Object.entries(groups).map(([vu, lines]) => ({ vu, lines, total: poTotal(lines) }));
    if (!list.length) return { error: "All quantities are 0 — return or cancel the order instead." };
    const keep = list.findIndex((g) => g.vu === o.vendor); if (keep > 0) list.unshift(list.splice(keep, 1)[0]); // original PO number goes to the first vendor
    return { list, patches, renamed, merged, fresh }; }
  ACT.poApprove = () => { const o = S.gro.orders[S.openPO]; const p = apPlan(o); if (p.error) return toast(p.error); S.f.apConfirm = true; drawModal(); };
  ACT.poConfirmBack = () => { S.f.apConfirm = false; drawModal(); };
  function confirmView(o) { const p = apPlan(o); if (p.error) { S.f.apConfirm = false; return poView(); } const note = String(S.f.f_apNote || "").trim();
    const many = p.list.length > 1; const grand = p.list.reduce((n, g) => n + g.total, 0);
    return `<div class="row between"><div><h2>Confirm before sending</h2><p class="small muted">${esc(o.no)} · ordered by ${esc(o.byName || "")} · deliver ${fmtD(o.deliverOn)}${many ? ` · split into <b>${p.list.length} orders</b>` : ""}</p></div><button class="btn ghost" data-act="poConfirmBack" aria-label="Back">✕</button></div>
      ${p.list.map((g, k) => { const v = S.gro.vendors[g.vu] || {}; return `<div class="card" style="background:var(--sunk);gap:6px"><div class="row between" style="flex-wrap:wrap;gap:6px"><div><b>${k === 0 ? esc(o.no) : `${esc(o.no)}-${k + 1}`}</b> → <b>${esc(vName(g.vu))}</b><div class="tiny muted">Email to ${esc(v.email || v.loginEmail || "vendor's registered email")} · terms ${esc(VD().termName(v.terms))}${v.phone ? " · " + esc(v.phone) : ""}</div></div><b class="num">${RM(g.total)}</b></div>
        <div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>${g.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="r num">${l.qty} ${esc(l.unit)}</td><td class="r num">${l.price ? RM(l.price) : "—"}</td><td class="r num">${RM(l.qty * l.price)}</td></tr>`).join("")}</tbody></table></div></div>`; }).join("")}
      ${p.renamed.length ? `<p class="small">Item list will be updated: ${esc(p.renamed.join("; "))}</p>` : ""}${p.fresh.length ? `<p class="small">New items added to the list: ${esc(p.fresh.map((x) => `${x.name} (${x.unit})`).join("; "))}</p>` : ""}${p.merged.length ? `<p class="small">Combined into one line: ${esc(p.merged.join("; "))}</p>` : ""}${note ? `<p class="small"><b>Note:</b> ${esc(note)}</p>` : ""}
      <div class="row between"><b>Total ${RM(grand)}</b><span class="tiny muted">Only the vendor's own prices are sent. Items with "—" go without a price — the vendor keys in the amount on delivery and that becomes their price for next time.</span></div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn gold" data-act="poConfirmSend" ${S.busy ? "disabled" : ""}>✓ Confirm & send to ${many ? p.list.length + " vendors" : esc(vName(p.list[0].vu))}</button><button class="btn ghost" data-act="poConfirmBack">Back to edit</button></div>`; }
  ACT.poConfirmSend = async () => { const o = S.gro.orders[S.openPO]; const p = apPlan(o); if (p.error) return toast(p.error); const note = String(S.f.f_apNote || "").trim(); const who = me().name || "";
    S.busy = true; drawModal();
    try { if (p.fresh.length) { await addItems(p.fresh); window.__drLog("Added grocery items", { detail: p.fresh.map((x) => x.name).join(", ") }); } await patchItems(p.patches); if (p.renamed.length) window.__drLog("Renamed grocery items", { detail: p.renamed.join("; ") });
      const split = p.list.length > 1; const nos = p.list.map((g, k) => (k === 0 ? o.no : `${o.no}-${k + 1}`));
      for (let k = 1; k < p.list.length; k++) { const g = p.list[k]; const id = `${o.id}-${k + 1}`;
        const d = { no: nos[k], vendor: g.vu, vendorName: vName(g.vu), by: o.by, byName: o.byName, deliverOn: o.deliverOn, createdAt: o.createdAt, updatedAt: nowIso(), status: "sent", terms: (S.gro.vendors[g.vu] || {}).terms || "COD", lines: g.lines, estTotal: g.total, note: o.note || "", splitFrom: o.no,
          approval: { by: S.uid, byName: who, at: nowIso(), note, split: true }, history: [...(o.history || []), { at: nowIso(), who, action: `Split from ${o.no} and sent to ${vName(g.vu)}`, note }] };
        await S.db.doc("po/" + id).set(d); S.gro.orders[id] = { id, ...d }; window.__drLog("Approved order and sent to vendor", { detail: `${d.no} · ${d.vendorName} (split from ${o.no})`, ref: ["po/" + id] }); notify(id, "new"); notify(id, "approved"); }
      const g0 = p.list[0]; const changed = split || g0.lines.length !== o.lines.length || g0.lines.some((l) => l.qty !== (o.lines.find((x) => x.id === l.id) || {}).qty);
      await poUpdate(o.id, { status: "sent", vendor: g0.vu, vendorName: vName(g0.vu), terms: (S.gro.vendors[g0.vu] || {}).terms || "COD", lines: g0.lines, estTotal: g0.total, ...(split ? { splitInto: nos.slice(1) } : {}), approval: { by: S.uid, byName: who, at: nowIso(), note, changed, split }, _note: (split ? `Split into ${nos.join(", ")}. ` : changed ? "Quantities changed. " : "") + note }, "Approved order and sent to vendor");
      lsSet("dr:ap:" + o.id, null); notify(o.id, "new"); notify(o.id, "approved");
      toast(split ? `Approved — split and sent to ${p.list.length} vendors` : `Approved — ${o.no} sent to ${vName(g0.vu)}`); S.f = {}; }
    catch (e) { console.error("approve failed", e); toast(e && !e.code && e.message && !/fetch|network|load failed/i.test(e.message) ? e.message : writeErr(e)); } finally { S.busy = false; drawModal(); render(); } };
  ACT.poReject = async () => { const o = S.gro.orders[S.openPO]; const note = String(S.f.f_apNote || "").trim(); if (!note) return toast("Write why you're returning it.");
    try { await poUpdate(o.id, { status: "rejected", approval: { by: S.uid, byName: me().name || "", at: nowIso(), note }, _note: note }, "Returned order to orderer", "rejected"); lsSet("dr:ap:" + o.id, null); toast("Returned. They've been emailed."); } catch (e) { toast(writeErr(e)); } drawModal(); render(); };
  ACT.poReceive = async (el) => { const ok = el.dataset.ok === "1"; const note = String(S.f.f_rcvNote || "").trim(); if (!ok && !note) return toast("Write what the problem is."); const id = S.openPO;
    try { await poUpdate(id, { status: ok ? "received" : "issue", receive: { at: nowIso(), by: S.uid, byName: me().name || "", ok, note }, _note: note }, ok ? "Confirmed delivery received" : "Reported a delivery problem", ok ? "received" : "issue");
      if (ok) { try { await addToStock(S.gro.orders[id]); } catch (_) { toast("Received, but the stock couldn't be updated."); } }
      toast(ok ? "Marked as received and added to stock" : "Problem reported to the vendor"); } catch (e) { toast(writeErr(e)); } drawModal(); render(); };
  ACT.poCancel = async () => { const note = String(S.f.f_cxNote || "").trim(); if (!note) return toast("Write the reason for cancelling."); const o = S.gro.orders[S.openPO];
    try { await poUpdate(S.openPO, { status: "cancelled", cancelled: { at: nowIso(), by: S.uid, note }, _note: note }, "Cancelled grocery order", o.approval ? "cancelled" : null); toast(o.approval ? "Order cancelled; the vendor has been told." : "Order cancelled."); } catch (e) { toast(writeErr(e)); } drawModal(); render(); };
  ACT.poResend = () => { notify(S.openPO, "new"); toast("Email sent to the vendor again."); };
  ACT.poReopen = async () => { const o = S.gro.orders[S.openPO]; const date = S.f.f_roDate || (o.deliverOn >= tomorrow() ? o.deliverOn : tomorrow()); if (date < todayStr()) return toast("Choose a delivery date from today onwards.");
    const note = String(S.f.f_roNote || "").trim();
    try { await poUpdate(o.id, { status: "review", deliverOn: date, cancelled: null, receive: null, approval: null, reopened: { at: nowIso(), by: S.uid, byName: me().name || "", from: o.deliverOn }, _note: `Delivery ${fmtD(date)}${note ? ". " + note : ""}` }, "Reopened cancelled order for approval", canManage() ? null : "review");
      toast(canManage() ? "Reopened — check it and press Review & approve when ready." : "Reopened — sent to the owner for approval."); S.f = {}; } catch (e) { toast(writeErr(e)); } drawModal(); render(); };

  /* ---- payments (owner) ---- */
  ACT.payOpen = (el) => { const o = S.gro.orders[el.dataset.id]; S.openPO = o.id; S.f = { payAmt: o.supply ? o.supply.total : o.estTotal, payDate: todayStr(), payMethod: "Bank transfer", payRef: "", payRcpt: null }; openModal(payForm); };
  function payForm() { const o = S.gro.orders[S.openPO]; const v = S.gro.vendors[o.vendor] || {};
    return `<div class="row between"><h2>Record payment · ${esc(o.no)}</h2><button class="btn ghost" data-act="poOpen" data-id="${esc(o.id)}" aria-label="Back">✕</button></div>
      <p class="small">${esc(vLabel(o))} · delivered total <b>${RM(o.supply ? o.supply.total : o.estTotal)}</b> · terms ${esc(VD().termName(termsOf(o)))} · due ${fmtD(dueOf(o))}</p>
      ${v.bank ? `<p class="small">Pay to: <b>${esc(v.bank)} ${esc(v.account || "")}</b>${v.bankDoc ? ` · <a href="#" data-open-file="${esc(v.bankDoc.id)}">bank QR / header</a>` : ""}</p>` : ""}
      <div class="form"><label class="fld"><span>Amount paid (RM) <b class="req">*</b></span><input type="number" step="0.01" min="0" data-pay="payAmt" value="${esc(S.f.payAmt)}"></label>
      <label class="fld"><span>Date paid <b class="req">*</b></span><input type="date" data-pay="payDate" value="${esc(S.f.payDate)}"></label>
      <label class="fld"><span>Method</span><select data-pay="payMethod">${["Bank transfer", "DuitNow QR", "Cash", "Cheque"].map((m) => `<option ${m === S.f.payMethod ? "selected" : ""}>${m}</option>`).join("")}</select></label>
      <label class="fld"><span>Reference no. (optional)</span><input data-pay="payRef" value="${esc(S.f.payRef)}"></label>
      <label class="fld full"><span>Payment receipt / transfer slip <b class="req">*</b></span><input type="file" id="payRcptFile" accept="image/*,application/pdf">${S.f.payRcpt ? `<span class="chip ok">Uploaded: ${esc(S.f.payRcpt.name)}</span>` : S.f.payUp ? `<span class="small muted">Uploading…</span>` : ""}</label></div>
      <p class="tiny muted">The vendor is emailed with the receipt attached and sees it in their portal.</p>
      <div class="row"><button class="btn gold" data-act="paySave" ${S.busy || S.f.payUp ? "disabled" : ""}>Save & email vendor</button><button class="btn ghost" data-act="poOpen" data-id="${esc(o.id)}">Back</button></div>`; }
  document.addEventListener("input", (e) => { const t = e.target; if (t.dataset && t.dataset.pay && S.f) S.f[t.dataset.pay] = t.value; });
  document.addEventListener("change", async (e) => { const t = e.target; if (t.dataset && t.dataset.pay && S.f) S.f[t.dataset.pay] = t.value;
    if (t.id === "payRcptFile" && t.files && t.files[0]) { const f = t.files[0]; if (f.size > 10 * 1024 * 1024) return toast("File is too big (max 10 MB)."); const o = S.gro.orders[S.openPO];
      S.f.payUp = true; drawModal(); const ext = ((f.name || "").match(/\.[A-Za-z0-9]{1,6}$/) || [""])[0].toLowerCase(); const path = `pay/${o.vendor}/${crypto.randomUUID()}${ext}`;
      const { error } = await sbc().storage.from("files").upload(path, f, { contentType: f.type || "application/octet-stream" }); S.f.payUp = false;
      if (error) toast("Couldn't upload. Try a smaller file."); else S.f.payRcpt = { id: path, name: f.name, type: f.type || "" }; drawModal(); } });
  ACT.paySave = async () => { const o = S.gro.orders[S.openPO]; const amt = r2(S.f.payAmt); if (!(amt > 0)) return toast("Enter the amount paid."); if (!S.f.payDate) return toast("Enter the date paid."); if (!S.f.payRcpt) return toast("Upload the payment receipt first.");
    const payment = { status: "paid", amount: amt, date: S.f.payDate, method: S.f.payMethod, ref: String(S.f.payRef || "").trim(), receipt: S.f.payRcpt, by: S.uid, byName: me().name || "", at: nowIso() };
    S.busy = true; drawModal();
    try { await poUpdate(o.id, { payment, _note: `${RM(amt)} · ${payment.method}${payment.ref ? " · " + payment.ref : ""}` }, "Recorded vendor payment", "paid"); toast("Payment recorded. The vendor has been emailed the receipt."); S.f = {}; openModal(poView); } catch (e) { toast(writeErr(e)); } finally { S.busy = false; drawModal(); render(); } };

  /* ---- spending & items (Groceries tab) ---- */
  function spendView() {
    const m = S.f.f_spM || todayStr().slice(0, 7); const os = Object.values(S.gro.orders).filter((o) => (o.deliverOn || "").startsWith(m) && payable(o));
    const byV = {}, byI = {}; let tot = 0, paid = 0; os.forEach((o) => { const t = o.supply ? o.supply.total : 0; tot += t; if (isPaid(o)) paid += o.payment.amount; byV[o.vendorName] = (byV[o.vendorName] || 0) + t; if (o.supply && o.supply.transport > 0) { byI["🚚 Transportation"] = byI["🚚 Transportation"] || { q: 0, amt: 0, unit: "trip" }; byI["🚚 Transportation"].q += 1; byI["🚚 Transportation"].amt += o.supply.transport; } (o.supply ? o.supply.lines : []).forEach((l) => { const k = l.name; byI[k] = byI[k] || { q: 0, amt: 0, unit: l.unit }; byI[k].q += +l.qty; byI[k].amt += l.qty * l.price; }); });
    const months = [...new Set(Object.values(S.gro.orders).map((o) => (o.deliverOn || "").slice(0, 7)).concat([todayStr().slice(0, 7)]))].filter(Boolean).sort().reverse();
    return `<div class="form" style="margin-top:8px">${sel("f_spM", "Month", months.map((x) => [x, monthName(x)]), m, { attrs: "data-rerender" })}</div>
    <div class="grid3"><div class="stat"><span class="v num">${RM(tot)}</span><span class="l">Delivered</span></div><div class="stat"><span class="v num">${RM(paid)}</span><span class="l">Paid</span></div><div class="stat"><span class="v num">${RM(tot - paid)}</span><span class="l">Still to pay</span></div></div>
    <h3>By vendor</h3><div class="tw"><table class="t"><tbody>${Object.entries(byV).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r num">${RM(v)}</td></tr>`).join("") || `<tr><td class="muted">Nothing delivered this month.</td></tr>`}</tbody></table></div>
    <h3>By item</h3><div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Avg price</th><th class="r">Amount</th></tr></thead><tbody>${Object.entries(byI).sort((a, b) => b[1].amt - a[1].amt).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r num">${r2(v.q)} ${esc(v.unit || "")}</td><td class="r num">${RM(v.q ? v.amt / v.q : 0)}</td><td class="r num">${RM(v.amt)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function itemsView() {
    const last = {}; Object.values(S.gro.orders).filter((o) => o.supply).sort((a, b) => (a.deliverOn || "").localeCompare(b.deliverOn || "")).forEach((o) => o.supply.lines.forEach((l) => (last[l.id] = { price: l.price, unit: l.unit, v: o.vendorName, at: o.deliverOn })));
    const q = (S.f.f_itQ || "").toLowerCase(); const cf = S.f.f_itC || "";
    const list = S.gro.items.filter((i) => (!q || i.name.toLowerCase().includes(q)) && (!cf || i.cat === cf)).sort((a, b) => (a.cat || "").localeCompare(b.cat || "") || a.name.localeCompare(b.name));
    return `<div class="form" style="margin-top:8px">${inp("f_itQ", "Search items", "", { ph: "e.g. ayam" })}${sel("f_itC", "Group", [["", "All groups"], ...Object.entries(CATN).filter(([k]) => !"FD".includes(k))], "", { attrs: "data-rerender" })}</div>
    <div class="row between"><span class="small muted">${S.gro.items.length} items. Last price comes from deliveries in this app, or the Groceries Log before that.</span><button class="btn sm" data-act="itAdd">+ Add item</button></div>
    ${S.f.itNew ? `<div class="card" style="background:var(--sunk);gap:6px"><h3>New item</h3><div class="form">${inp("f_niName", "Item name", "")}${sel("f_niUnit", "Unit", UNITS, "kg")}${sel("f_niCat", "Group", Object.entries(CATN).filter(([k]) => !"FD".includes(k)), "V")}${inp("f_niPrice", "Target price per unit (RM, optional)", "", { type: "number", attrs: 'step="0.01"' })}</div><div class="row"><button class="btn sm gold" data-act="itSave">Add item</button><button class="btn sm ghost" data-act="itAdd">Cancel</button></div></div>` : ""}
    <div class="tw"><table class="t"><thead><tr><th>Item</th><th>Unit</th><th class="r">Target / unit</th><th class="r">Best vendor price</th><th class="r">Last bought</th></tr></thead><tbody>
    ${list.map((i) => { const vp = Object.entries(S.gro.prices).map(([u, ps]) => [u, ps[i.id]]).filter(([, p]) => p && p.price > 0).sort((a, b) => a[1].price - b[1].price)[0]; const lb = last[i.id] || (i.last && { ...i.last, v: "Groceries Log" });
      if (S.f.itEdit === i.id) return `<tr style="background:var(--sunk)"><td colspan="5"><div class="form">${inp("f_ieName", "Item name", i.name)}${sel("f_ieUnit", "Unit", [...new Set([...UNITS, i.unit])], i.unit)}${sel("f_ieCat", "Group", CAT_LIST(), i.cat)}${inp("f_iePrice", "Target price per unit (RM)", i.per || "", { type: "number", attrs: 'step="0.01"' })}</div><p class="tiny muted">Renaming keeps the same item, so its orders, stock and price history stay linked. Past orders keep the name they were ordered with.</p><div class="row"><button class="btn sm gold" data-act="itEditSave" data-id="${esc(i.id)}">Save</button><button class="btn sm ghost" data-act="itEdit" data-id="">Cancel</button></div></td></tr>`;
      return `<tr><td>${esc(i.name)} <a href="#" class="tiny" data-act="itEdit" data-id="${esc(i.id)}">edit</a><div class="tiny muted">${esc(CATN[i.cat] || "")}${i.note ? " · " + esc(i.note) : ""}</div></td><td>${esc(i.unit)}</td><td class="r num">${i.per ? RM(i.per) : "—"}</td><td class="r num">${vp ? `${RM(vp[1].price)}<div class="tiny muted">${esc(vName(vp[0]))}</div>` : "—"}</td><td class="r num">${lb ? `${RM(lb.price)}${lb.unit && lb.unit !== i.unit ? "/" + esc(lb.unit) : ""}${i.per && lb.price > i.per && (!lb.unit || lb.unit === i.unit) ? ' <span class="chip bad">above target</span>' : ""}<div class="tiny muted">${esc(lb.v)} · ${mmm(lb.at)}</div>` : "—"}</td></tr>`; }).join("")}</tbody></table></div>`;
  }
  ACT.itAdd = () => { S.f.itNew = !S.f.itNew; render(); };
  ACT.itEdit = (el) => { ["f_ieName", "f_ieUnit", "f_ieCat", "f_iePrice"].forEach((k) => delete S.f[k]); S.f.itEdit = el.dataset.id || null; render(); };
  ACT.itEditSave = async (el) => { const it = item(el.dataset.id); const name = String(S.f.f_ieName ?? it.name).trim().replace(/\s+/g, " "); if (!name) return toast("Enter the item name.");
    const unit = S.f.f_ieUnit ?? it.unit, cat = S.f.f_ieCat ?? it.cat, pr = S.f.f_iePrice === undefined ? undefined : +S.f.f_iePrice > 0 ? r2(S.f.f_iePrice) : null;
    const p = {}; if (name !== it.name) p.name = name; if (unit !== it.unit) p.unit = unit; if (cat !== it.cat) p.cat = cat; if (pr !== undefined && pr !== (it.per || null)) p.packPrice = pr;
    if (!Object.keys(p).length) { S.f.itEdit = null; return render(); }
    try { await patchItems({ [it.id]: p }); window.__drLog("Edited grocery item", { detail: `${it.name}${p.name ? " → " + p.name : ""}${p.unit ? " · unit " + it.unit + " → " + p.unit : ""}` }); toast("Item updated"); S.f.itEdit = null; } catch (e) { toast(e.message || writeErr(e)); } render(); };
  ACT.itSave = async () => { const name = String(S.f.f_niName || "").trim(); if (!name) return toast("Enter the item name."); if (S.gro.items.some((i) => i.name.toLowerCase() === name.toLowerCase())) return toast("That item is already in the list.");
    const pr = +S.f.f_niPrice > 0 ? r2(S.f.f_niPrice) : null;
    try { await addItems([{ id: "c" + Date.now().toString(36), name, unit: S.f.f_niUnit || "kg", cat: S.f.f_niCat || "V", packQty: 1, packPrice: pr }]); window.__drLog("Added grocery item", { detail: name }); toast(`${name} added`); S.f = {}; } catch (e) { toast(writeErr(e)); } render(); };
  document.addEventListener("input", (e) => { if (e.target.id === "f_itQ") { clearTimeout(S._iq); S._iq = setTimeout(render, 300); } });

  /* ---- Vendors tab: registrations, vendor list, payments ---- */
  S.vendRegs = null;
  async function loadVendRegs() { const { data } = await sbc().from("members").select("*").eq("requested_role", "vendor").order("registered_at", { ascending: false }); S.vendRegs = data || []; softRender(); }
  ADMIN.vendors = () => {
    if (!canManage()) return `<div class="card"><h2>Vendors</h2><p class="small muted">Only people who manage groceries can see vendors.</p></div>`;
    startGro(); if (!S.gro.ready) return `<div class="loader">Loading vendors…</div>`;
    const pend = (S.vendRegs || []).filter((m) => m.status === "pending"); const unpaid = Object.values(S.gro.orders).filter((o) => payable(o) && !isPaid(o));
    const t = S.venTab || (pend.length ? "reg" : "list");
    const body = t === "reg" ? regsView(pend) : t === "pay" ? paymentsView() : vendorsView();
    return `<div class="card"><div class="row between"><div><h2>Vendors</h2><p class="small muted">Suppliers and freelancers: approve registrations, manage vendors, and pay deliveries.</p></div><button class="btn sm ghost" data-act="venRefresh">Refresh</button></div>
      <div class="grid3"><div class="stat"><span class="v num">${activeVendors().length}</span><span class="l">Active vendors</span></div><div class="stat"><span class="v num">${pend.length}</span><span class="l">Waiting for approval</span></div><div class="stat"><span class="v num">${RM(unpaid.reduce((n, o) => n + (o.supply ? o.supply.total : 0), 0))}</span><span class="l">Unpaid (${unpaid.length} deliveries)</span></div></div></div>
      <div class="card">${subTabs("venTab", t, [["reg", "Registrations", pend.length], ["list", "Vendors"], ["pay", "Payments", unpaid.length]])}${body}</div>`;
  };
  ACT.venRefresh = () => { loadVendRegs(); toast("Refreshed"); };
  function regsView(pend) {
    const rest = (S.vendRegs || []).filter((m) => m.status !== "pending").slice(0, 20);
    const card = (m, actions) => `<div class="card" style="background:var(--sunk);gap:6px"><div class="row between"><div><b>${esc((m.vendor && m.vendor.bizName) || m.name || m.email)}</b><div class="small muted">${esc(m.name || "")} · ${esc(m.phone || "")} · ${esc(m.email)} · registered ${fmtDT(m.registered_at || m.created_at)}</div></div><span class="chip ${m.status === "approved" ? "ok" : m.status === "pending" ? "warn" : "bad"}">${esc(m.status)}</span></div>
      ${m.vendor && window.__drVendorBox ? window.__drVendorBox(m.vendor) : ""}${m.note ? `<p class="small">Note: ${esc(m.note)}</p>` : ""}${actions}</div>`;
    return `<div class="list" style="margin-top:8px">${pend.map((m) => card(m, `<div class="form">${inp("f_rn_" + m.id, "Note (shown to the vendor if rejected)", "")}</div><div class="row" style="gap:8px"><button class="btn gold" data-act="venDecide" data-id="${m.id}" data-do="approved">Approve</button><button class="btn danger" data-act="venDecide" data-id="${m.id}" data-do="rejected">Reject</button></div>`)).join("") || `<div class="empty">No vendor registrations waiting. Vendors register at the website as "Vendor / Supplier".</div>`}</div>
      ${rest.length ? `<details style="margin-top:8px"><summary class="small">Earlier decisions (${rest.length})</summary><div class="list">${rest.map((m) => card(m, "")).join("")}</div></details>` : ""}`;
  }
  ACT.venDecide = async (el) => { const id = el.dataset.id, st = el.dataset.do; const note = String(S.f["f_rn_" + id] || "").trim(); if (st === "rejected" && !note) return toast("Write a short note on why it's rejected.");
    el.disabled = true; try { const r = await window.__drVendorDecide(id, st, note); toast(st === "approved" ? `Approved${r.emailed ? " — approval email sent" : " (email didn't send)"}` : `Rejected${r.emailed ? " — email sent" : ""}`); await loadVendRegs(); } catch (e) { el.disabled = false; toast(e.message || "Couldn't save."); } };
  function vendorsView() {
    const vs = Object.values(S.gro.vendors); if (!vs.length) return `<div class="empty" style="margin-top:8px">No approved vendors yet.</div>`; const t = todayStr();
    return `<div class="list" style="margin-top:8px">${vs.map((v) => { const n = Object.values(S.gro.orders).filter((o) => o.vendor === v.uid).length; const priced = Object.values(S.gro.prices[v.uid] || {}).filter((p) => p.price > 0).length; const exp = v.ssmExpiry, expd = exp && exp < t, soon = exp && !expd && exp <= addDays(t, 30);
      return `<div class="card" style="background:var(--sunk);gap:6px"><div class="row between"><b>${esc(v.bizName || v.name)}</b><span class="row" style="gap:6px">${expd ? '<span class="chip bad">SSM expired</span>' : soon ? '<span class="chip warn">SSM expiring</span>' : ""}<span class="chip ${v.active === false ? "bad" : "ok"}">${v.active === false ? "Off" : "Active"}</span></span></div>
      ${window.__drVendorBox ? window.__drVendorBox(v) : ""}
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><span class="small">${n} orders · ${priced} prices set</span>${v.ssmCert ? `<button class="btn sm" data-act="viewFile" data-id="${esc(v.ssmCert.id)}" data-name="SSM certificate" data-type="${esc(v.ssmCert.type || "")}">SSM certificate</button>` : v.type !== "freelance" ? `<span class="chip warn">SSM certificate not uploaded</span>` : ""}
        <label class="small" style="display:inline-flex;gap:6px;align-items:center">Terms <select data-vterms="${esc(v.uid)}">${VD().PAY_TERMS.map(([k, l]) => `<option value="${k}" ${String(v.terms || "COD") === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        <button class="btn sm ghost" data-act="vendToggle" data-uid="${esc(v.uid)}">${v.active === false ? "Turn on" : "Turn off"}</button></div></div>`; }).join("")}</div>`;
  }
  document.addEventListener("change", async (e) => { const t = e.target; if (!t.dataset || !t.dataset.vterms) return; try { await S.db.doc("vend/" + t.dataset.vterms).update({ terms: t.value }); window.__drLog("Changed vendor payment terms", { detail: `${vName(t.dataset.vterms)} → ${VD().termName(t.value)}` }); toast("Payment terms saved"); } catch (er) { toast(writeErr(er)); } });
  ACT.vendToggle = async (el) => { const v = S.gro.vendors[el.dataset.uid]; try { await S.db.doc("vend/" + v.uid).update({ active: v.active === false }); window.__drLog(v.active === false ? "Turned vendor on" : "Turned vendor off", { detail: v.bizName || v.name }); toast(v.active === false ? "Vendor turned on" : "Vendor turned off — can't be chosen for new orders"); } catch (e) { toast(writeErr(e)); } };
  function paymentsView() {
    const all = Object.values(S.gro.orders).filter(payable); const t = todayStr();
    const unpaid = all.filter((o) => !isPaid(o)).sort((a, b) => dueOf(a).localeCompare(dueOf(b))); const paid = all.filter(isPaid).sort((a, b) => (b.payment.date || "").localeCompare(a.payment.date || "")).slice(0, 30);
    const row = (o) => `<tr><td><a href="#" data-act="poOpen" data-id="${esc(o.id)}"><b>${esc(o.no)}</b></a><div class="tiny muted">${esc(vLabel(o))} · delivered ${fmtD(o.deliverOn)}</div></td><td class="small">${esc(VD().termName(termsOf(o)))}</td><td>${payChip(o)}</td><td class="r num">${RM(o.supply ? o.supply.total : o.estTotal)}</td><td>${isPaid(o) ? `<button class="btn sm ghost" data-act="viewFile" data-id="${esc(o.payment.receipt.id)}" data-name="Payment receipt" data-type="${esc(o.payment.receipt.type || "")}">Receipt</button>` : `<button class="btn sm gold" data-act="payOpen" data-id="${esc(o.id)}">Pay</button>`}</td></tr>`;
    return `<h3 style="margin-top:8px">To pay</h3><div class="tw"><table class="t"><thead><tr><th>Order</th><th>Terms</th><th>Status</th><th class="r">Amount</th><th></th></tr></thead><tbody>${unpaid.map(row).join("") || `<tr><td colspan="5" class="muted">Nothing to pay.</td></tr>`}</tbody></table></div>
      <h3>Paid</h3><div class="tw"><table class="t"><tbody>${paid.map(row).join("") || `<tr><td class="muted">No payments yet.</td></tr>`}</tbody></table></div>`;
  }


  /* ---- Access (Super Admin shares Groceries with chosen people) ---- */
  S.groPeople = null;
  async function loadPeople() { const { data } = await sbc().from("members").select("id,name,email,role,status,gro_access,can_order,app_uid").eq("status", "approved").order("name"); S.groPeople = (data || []).filter((m) => m.role !== "vendor"); softRender(); }
  function accessView() {
    if (!S.groPeople) { loadPeople(); return `<div class="loader">Loading people…</div>`; }
    const isHoc = (m) => /head of chef/i.test(((S.hr || {})[m.app_uid] || {}).role || "");
    const lvl = (m) => (m.role === "super" ? "super" : m.gro_access === "none" ? "none" : m.gro_access || (m.can_order ? "order" : isHoc(m) ? "default" : "none"));
    return `<p class="small muted" style="margin-top:8px">Choose who can use Groceries. <b>View</b> = see orders, stock and spending. <b>Order & stock</b> = also count stock and submit orders (they come to you for approval). <b>Manage</b> = also approve orders, vendors and payments. Everyone else can't see Groceries at all.</p>
      <div class="tw"><table class="t"><thead><tr><th>Person</th><th>Role</th><th>Grocery access</th></tr></thead><tbody>${S.groPeople.map((m) => `<tr><td>${esc(m.name || m.email)}<div class="tiny muted">${esc(m.email)}</div></td><td class="small">${esc({ super: "Super Admin", admin: "Admin", head: "Dept Head", staff: "Staff" }[m.role] || m.role)}</td>
        <td>${lvl(m) === "super" ? `<span class="chip gold">Full (Super Admin)</span>` : `<select data-groacc="${esc(m.id)}">${(isHoc(m) && !m.gro_access ? [["default", "Order & stock (Head of Chef default)"]] : []).concat([["none", "No access"], ["view", "View"], ["order", "Order & stock"], ["manage", "Manage"]]).map(([k, l]) => `<option value="${k}" ${lvl(m) === k ? "selected" : ""}>${l}</option>`).join("")}</select>`}</td></tr>`).join("")}</tbody></table></div>`;
  }
  document.addEventListener("change", async (e) => { const t = e.target; if (!t.dataset || !t.dataset.groacc) return; const m = (S.groPeople || []).find((x) => x.id === t.dataset.groacc);
    if (t.value === "default") return; const { error } = await sbc().rpc("admin_set_gro_access", { p_id: m.id, p_level: t.value }); if (error) { toast(error.message); return loadPeople(); }
    m.gro_access = t.value; m.can_order = ["order", "manage"].includes(t.value); window.__drLog(t.value !== "none" ? "Shared grocery access" : "Removed grocery access", { about: m.app_uid, aboutName: m.name || m.email, detail: { view: "View", order: "Order & stock", manage: "Manage" }[t.value] || "No access" });
    toast(`${m.name || m.email}: ${{ view: "view only", order: "can count stock and order", manage: "can manage groceries" }[t.value] || "no grocery access"}`); });

  /* ======================= WIRING: tabs, staff nav, views ======================= */
  const _drawAdminTabs = drawAdminTabs;
  drawAdminTabs = function () { _drawAdminTabs(); if (!S.isOwner) return; startGro(); const all = Object.values(S.gro.orders);
    const chk = all.filter((o) => o.status === "delivered" || o.status === "issue").length + (canManage() ? all.filter((o) => o.status === "review").length : 0);
    const pend = (S.vendRegs || []).filter((m) => m.status === "pending").length;
    const add = (k, l, c) => `<button class="tab" data-act="tab" data-k="${k}" aria-current="${S.tab === k}">${l}${c ? `<span class="cnt">${c}</span>` : ""}</button>`;
    const box = $("#tabsIn"); const st = box.querySelector('[data-k="map"]'); const html = (canView() ? add("groceries", "Groceries", chk) : "") + (canManage() ? add("vendors", "Vendors", pend) : "") + add("activity", "Activity");
    if (st) st.insertAdjacentHTML("beforebegin", html); else box.insertAdjacentHTML("beforeend", html); if (typeof centerTab === "function") centerTab(); };
  setInterval(() => { if (canManage() && groStarted && !document.hidden) loadVendRegs(); }, 120000);
  const CART = '<svg viewBox="0 0 24 24"><path d="M3 4h2l2.4 11h11l2-8H6.2"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/></svg>';
  const _drawStaffNav = drawStaffNav;
  drawStaffNav = function () { _drawStaffNav(); if (!canView()) return; startGro(); $("#bnavIn").insertAdjacentHTML("beforeend", `<button data-act="stab" data-k="order" aria-current="${S.stab === "order"}">${CART}Groceries</button>`); };
  const _staffView = staffView;
  staffView = function () {
    const banner = S.viewAs ? `<div class="banner info" style="position:sticky;top:0;z-index:5"><div><b class="t">Viewing as ${esc(nameOf(S.viewAs.uid))} — view only</b><span class="small">This is exactly what they see. Buttons won't change anything.</span></div><button class="btn sm gold" data-act="exitViewAs">Exit</button></div>` : "";
    if (S.stab === "order" && canView()) return banner + groStaffView();
    if (S.isOwner && !S.viewAs && S.mode === "staff") {
      const people = Object.keys(S.self || {}).map((u) => ({ u, n: nameOf(u), st: staffStatus(u) })).sort((a, b) => (isArchived(a.u) ? 1 : 0) - (isArchived(b.u) ? 1 : 0) || a.n.localeCompare(b.n));
      const picker = `<div class="card" style="gap:8px"><h2>See a staff member's view</h2><p class="small muted">Choose anyone who has registered to see their portal exactly as they see it — clock in, leave, pay, contract and profile. View only: nothing can be changed.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><div style="flex:1;min-width:220px">${sel("f_viewAsU", "Staff member", [["", "Choose staff…"], ...people.map((p) => [p.u, `${p.n}${p.st && p.st.t ? " — " + p.st.t : ""}`])], "")}</div><button class="btn gold" data-act="viewAs" data-pick="1">👁 View their portal</button></div></div>`;
      if (!S.mySelf) return picker + `<details class="card"><summary class="small">Register yourself as staff (only if you also work as staff)</summary>${_staffView()}</details>`;
      return picker + _staffView();
    }
    let h = _staffView();
    if (S.stab === "me" && S.mySelf && S.myHr) { loadMyLogs(); h += `<div class="card"><h2>My activity</h2><p class="small muted">Only you (and the owner) can see this.</p>${logList(S.myLogs, false)}</div>`; }
    return banner + h;
  };
  /* log sign-in once per session */
  let first = true; try { first = !sessionStorage.getItem("drSignedIn"); sessionStorage.setItem("drSignedIn", "1"); } catch (_) {}
  if (first) setTimeout(() => window.__drLog && window.__drLog("Signed in"), 4000);
  const _writeErr = writeErr; writeErr = (e) => (e && e.code === "readonly" ? "View only — nothing was changed." : _writeErr(e));
  wrapActs();
  setTimeout(wrapActs, 4000);
  if (S.db) render();
})();

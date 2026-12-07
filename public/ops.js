/* Dapur Rajawali HR — activity log, view-as-staff, and Groceries (orders to vendors).
   Loaded after the main app script; uses the app's helpers (S, ACT, ADMIN, esc, RM, openModal…). */
(function () {
  "use strict";
  const me = () => window.__drMe || {};
  const sbc = () => window.__sb;
  const canOrder = () => !!(S.isOwner || me().can_order);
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
    archToggle: "Changed archive", ackSave: "Changed acknowledgements", emSave: "Changed email events",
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
  function wrapActs() {
    for (const k of Object.keys(ACT)) { const f = ACT[k]; if (typeof f !== "function" || f.__w || SKIP.has(k)) continue;
      const w = async function (el, ev) { const ctx = { name: k, paths: [], el: el && el.dataset ? { ...el.dataset } : {} }; const prev = window.__drCtx; window.__drCtx = ctx;
        try { return await f.call(this, el, ev); } finally { window.__drCtx = prev; if (ctx.paths.length && !ctx.paths.every((p) => p.startsWith("log/"))) logCtx(ctx); } };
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
  ACT.viewAs = (el) => { const u = (el && el.dataset.uid) || S.openStaff; if (!u) return; closeModal(); S.viewAs = { own: S.viewAs ? S.viewAs.own : S.uid, uid: u }; S.uid = u; window.__drReadOnly = true; restartStaffSubs(); S.mode = "staff"; S.stab = "clock"; S.f = {}; render(); window.scrollTo(0, 0); };
  ACT.exitViewAs = () => { if (!S.viewAs) return; S.uid = S.viewAs.own; S.viewAs = null; window.__drReadOnly = false; restartStaffSubs(); S.mode = "admin"; S.f = {}; render(); };
  const _toggleMode = ACT.toggleMode; ACT.toggleMode = (el) => { if (S.viewAs) return ACT.exitViewAs(); return _toggleMode(el); };
  const _staffSheet = staffSheet;
  staffSheet = function () { const h = _staffSheet(); const u = S.openStaff; if (!S.self[u]) return h;
    return `<div class="row" style="gap:8px;margin-bottom:8px"><button class="btn sm" data-act="viewAs" data-uid="${esc(u)}">👁 View their portal</button><span class="tiny muted">See exactly what ${esc(nameOf(u).split(" ")[0])} sees. View only.</span></div>` + h; };

  /* ======================= GROCERIES ======================= */
  const CATN = { F: "Fresh & eggs", D: "Dry goods", S: "Spices & sauces", M: "Drinks", O: "Other" };
  const ST = { sent: ["Waiting for vendor", "warn"], accepted: ["Accepted by vendor", "info"], delivered: ["Delivered — check it", "gold"], received: ["Received", "ok"], issue: ["Problem reported", "bad"], cancelled: ["Cancelled", ""] };
  S.gro = { items: [], vendors: {}, prices: {}, orders: {}, ready: false };
  let groStarted = false;
  function startGro() {
    if (groStarted || !canOrder() || !S.db) return; groStarted = true; const db = S.db;
    sub("groItems", () => db.doc("cat/items").onSnapshot((s) => { const d = s.exists ? s.data() : {}; S.gro.items = (d.items || []).map((r) => Array.isArray(r) ? { id: r[0], name: r[1], unit: r[2], packQty: r[3], packPrice: r[4], note: r[5], cat: r[6], per: r[3] ? r2(r[4] / r[3]) : null } : r); S.gro.ready = true; softRender(); }, err));
    sub("groVend", () => db.collection("vend").onSnapshot((q) => { const o = {}; q.docs.forEach((d) => (o[d.id] = { uid: d.id, ...d.data() })); S.gro.vendors = o; Object.keys(o).forEach((u) => sub("groPrice:" + u, () => db.doc(`vend/${u}/prices`).onSnapshot((s) => { S.gro.prices[u] = (s.exists && s.data().items) || {}; softRender(); }, err))); softRender(); }, err));
    sub("groPO", () => db.collection("po").onSnapshot((q) => { const o = {}; q.docs.forEach((d) => (o[d.id] = { id: d.id, ...d.data() })); S.gro.orders = o; softRender(); }, err));
  }
  const item = (id) => S.gro.items.find((i) => i.id === id);
  const vName = (u) => { const v = S.gro.vendors[u] || {}; return v.bizName || v.name || "Vendor"; };
  const priceFor = (vu, id) => { const p = (S.gro.prices[vu] || {})[id]; if (p && p.price > 0) return { price: +p.price, src: "vendor" }; const it = item(id); return { price: it && it.per ? it.per : 0, src: "target" }; };
  const poTotal = (lines) => r2((lines || []).reduce((n, l) => n + (+l.qty || 0) * (+l.price || 0), 0));
  const stChip = (s) => `<span class="chip ${(ST[s] || ["", ""])[1]}">${(ST[s] || [s])[0]}</span>`;
  const activeVendors = () => Object.values(S.gro.vendors).filter((v) => v.active !== false);
  async function notify(id, event) { try { const r = await sbc().functions.invoke("send-mail", { body: { kind: "po_event", id, event } }); if (r.error) throw r.error; } catch (_) { toast("Saved. The email notification didn't send."); } }

  function orderCard(o) {
    const sup = o.supply; const tot = sup ? sup.total : o.estTotal;
    return `<button class="item" data-act="poOpen" data-id="${esc(o.id)}" style="text-align:left;width:100%"><div class="av" style="font-size:.8rem">${esc((o.vendorName || "V").slice(0, 2).toUpperCase())}</div>
      <div style="flex:1;min-width:0"><b>${esc(o.no)}</b> · ${esc(o.vendorName || vName(o.vendor))}<div class="small muted">Deliver ${fmtD(o.deliverOn)} · ${(o.lines || []).length} items · by ${esc(o.byName || "")}</div></div>
      <div style="text-align:right">${stChip(o.status)}<div class="small num">${RM(tot || 0)}${sup ? "" : " est."}</div></div></button>`;
  }
  function ordersBlock(filter) {
    const all = Object.values(S.gro.orders).sort((a, b) => (b.deliverOn || "").localeCompare(a.deliverOn || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    const f = S.f.f_poF || "open"; const vf = S.f.f_poV || "";
    const list = all.filter((o) => (f === "all" || (f === "open" ? !["received", "cancelled"].includes(o.status) : o.status === f)) && (!vf || o.vendor === vf) && (!filter || filter(o)));
    const cnt = (s) => all.filter((o) => o.status === s).length;
    return `<div class="row" style="gap:6px;flex-wrap:wrap">${[["open", "Open"], ["sent", `Waiting (${cnt("sent")})`], ["delivered", `To check (${cnt("delivered")})`], ["issue", `Problems (${cnt("issue")})`], ["received", "Received"], ["all", "All"]].map(([k, l]) => `<button class="btn sm ${f === k ? "gold" : "ghost"}" data-act="poFilter" data-k="${k}">${l}</button>`).join("")}</div>
      ${S.isOwner ? `<div class="form" style="margin-top:6px">${sel("f_poV", "Vendor", [["", "All vendors"], ...Object.values(S.gro.vendors).map((v) => [v.uid, v.bizName || v.name])], "", { attrs: "data-rerender" })}</div>` : ""}
      <div class="list" style="margin-top:8px">${list.map(orderCard).join("") || `<div class="empty">No orders here.</div>`}</div>`;
  }
  ACT.poFilter = (el) => { S.f.f_poF = el.dataset.k; render(); };
  function groHeader() {
    const t = tomorrow(); const all = Object.values(S.gro.orders); const tm = all.filter((o) => o.deliverOn === t && o.status !== "cancelled");
    return `<div class="card"><div class="row between"><div><h2>Groceries</h2><p class="small muted">Order from vendors for the next day. The vendor is notified, delivers, and records what was actually supplied with a receipt.</p></div><button class="btn gold" data-act="poNew">+ New order</button></div>
      <div class="grid3"><div class="stat"><span class="v num">${tm.length}</span><span class="l">For tomorrow (${fmtD(t)})</span></div><div class="stat"><span class="v num">${all.filter((o) => o.status === "delivered").length}</span><span class="l">Delivered — please check</span></div><div class="stat"><span class="v num">${all.filter((o) => o.status === "issue").length}</span><span class="l">Problems</span></div></div></div>`;
  }
  function groStaffView() {
    startGro(); if (!S.gro.ready) return `<div class="loader">Loading groceries…</div>`;
    return groHeader() + `<div class="card">${ordersBlock()}</div>`;
  }
  ADMIN.groceries = () => {
    startGro(); if (!S.gro.ready) return `<div class="loader">Loading groceries…</div>`;
    const t = S.groTab || "orders";
    const tabs = `<div class="row" style="gap:6px;flex-wrap:wrap">${[["orders", "Orders"], ["spend", "Spending"], ["vendors", "Vendors"], ["items", "Items & prices"]].map(([k, l]) => `<button class="btn sm ${t === k ? "gold" : "ghost"}" data-act="groTab" data-k="${k}">${l}</button>`).join("")}</div>`;
    const body = t === "spend" ? spendView() : t === "vendors" ? vendorsView() : t === "items" ? itemsView() : ordersBlock();
    return groHeader() + `<div class="card">${tabs}${body}</div>`;
  };
  ACT.groTab = (el) => { S.groTab = el.dataset.k; S.f = {}; render(); };

  /* ---- new order ---- */
  ACT.poNew = () => { S.f = { po: { vendor: "", date: tomorrow(), lines: [{ item: "", qty: "" }], note: "" } }; openModal(poForm); };
  function itemOptions(selId) {
    const groups = {}; S.gro.items.forEach((i) => (groups[i.cat || "O"] = groups[i.cat || "O"] || []).push(i));
    return `<option value="">Choose item…</option>` + Object.entries(groups).map(([c, arr]) => `<optgroup label="${esc(CATN[c] || c)}">${arr.sort((a, b) => a.name.localeCompare(b.name)).map((i) => `<option value="${esc(i.id)}" ${i.id === selId ? "selected" : ""}>${esc(i.name)} (${esc(i.unit)})</option>`).join("")}</optgroup>`).join("");
  }
  function poForm() {
    const p = S.f.po; const vs = activeVendors();
    const lines = p.lines.map((l, i) => { const it = item(l.item); const pr = p.vendor && l.item ? priceFor(p.vendor, l.item) : { price: it && it.per || 0, src: "target" }; const amt = (+l.qty || 0) * pr.price;
      return `<tr><td><select data-po="item" data-i="${i}" style="width:100%">${itemOptions(l.item)}</select>${it && it.note ? `<div class="tiny muted">${esc(it.note)}</div>` : ""}</td>
        <td style="width:92px"><input data-po="qty" data-i="${i}" type="number" step="0.01" min="0" value="${esc(l.qty)}" style="width:100%"></td><td class="small">${it ? esc(it.unit) : ""}</td>
        <td class="r num small">${pr.price ? RM(pr.price) : "—"}${pr.src === "target" && pr.price ? '<div class="tiny muted">target</div>' : ""}</td><td class="r num">${amt ? RM(amt) : ""}</td><td><button class="btn sm ghost" data-act="poDelLine" data-i="${i}" aria-label="Remove">✕</button></td></tr>`; }).join("");
    const est = p.lines.reduce((n, l) => n + (l.item ? (+l.qty || 0) * (p.vendor ? priceFor(p.vendor, l.item).price : (item(l.item) || {}).per || 0) : 0), 0);
    return `<div class="row between"><h2>New grocery order</h2><button class="btn ghost" data-act="close" aria-label="Close">✕</button></div>
    ${vs.length ? "" : `<div class="banner bad"><div><b class="t">No vendors yet</b><span class="small">Vendors register on the website as "Vendor / Supplier" and the owner approves them in Users.</span></div></div>`}
    <div class="form"><label class="fld"><span>Vendor <b class="req">*</b></span><select data-po="vendor"><option value="">Choose vendor…</option>${vs.map((v) => `<option value="${esc(v.uid)}" ${v.uid === p.vendor ? "selected" : ""}>${esc(v.bizName || v.name)}${v.supplies ? " — " + esc(v.supplies) : ""}</option>`).join("")}</select></label>
    <label class="fld"><span>Deliver on <b class="req">*</b></span><input type="date" data-po="date" value="${esc(p.date)}" min="${todayStr()}"></label></div>
    <div class="tw"><table class="t"><thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th class="r">Price / unit</th><th class="r">Amount</th><th></th></tr></thead><tbody>${lines}</tbody></table></div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="poAddLine">+ Add item</button><button class="btn sm ghost" data-act="poNewItem">Item not in the list?</button></div>
    ${S.f.newItem ? `<div class="card" style="background:var(--sunk);gap:6px"><h3>Add a new item to the list</h3><div class="form">${inp("f_niName", "Item name", "")}${sel("f_niUnit", "Unit", [["kg", "kg"], ["pcs", "pcs"], ["L", "L"], ["pack", "pack"], ["tray", "tray"], ["bundle", "bundle"]], "kg")}${sel("f_niCat", "Group", Object.entries(CATN), "F")}${inp("f_niPrice", "Target price per unit (RM, optional)", "", { type: "number", attrs: 'step="0.01"' })}</div><div class="row"><button class="btn sm gold" data-act="poSaveItem">Add item</button><button class="btn sm ghost" data-act="poNewItem">Cancel</button></div></div>` : ""}
    <label class="fld full"><span>Note for the vendor (optional)</span><input data-po="note" value="${esc(p.note)}" placeholder="e.g. deliver before 9am, call when outside"></label>
    <div class="row between"><b>Estimated total ${RM(est)}</b><span class="tiny muted">Prices come from the vendor's price list; "target" means the vendor hasn't set one.</span></div>
    <div class="row"><button class="btn gold" data-act="poSend" ${S.busy ? "disabled" : ""}>Send order to vendor</button><button class="btn ghost" data-act="close">Cancel</button></div>`;
  }
  document.addEventListener("change", (e) => { const t = e.target; if (!t.dataset || !t.dataset.po || !S.f.po) return; const p = S.f.po;
    if (t.dataset.po === "vendor") p.vendor = t.value; else if (t.dataset.po === "date") p.date = t.value; else if (t.dataset.po === "note") p.note = t.value;
    else { const l = p.lines[+t.dataset.i]; if (l) l[t.dataset.po] = t.value; }
    if (modalRender) drawModal(); });
  document.addEventListener("input", (e) => { const t = e.target; if (t.dataset && t.dataset.po === "note" && S.f.po) S.f.po.note = t.value; if (t.dataset && t.dataset.po === "qty" && S.f.po) { const l = S.f.po.lines[+t.dataset.i]; if (l) l.qty = t.value; } });
  ACT.poAddLine = () => { S.f.po.lines.push({ item: "", qty: "" }); drawModal(); };
  ACT.poDelLine = (el) => { S.f.po.lines.splice(+el.dataset.i, 1); if (!S.f.po.lines.length) S.f.po.lines.push({ item: "", qty: "" }); drawModal(); };
  ACT.poNewItem = () => { S.f.newItem = !S.f.newItem; drawModal(); };
  ACT.poSaveItem = async () => { const name = String(S.f.f_niName || "").trim(); if (!name) return toast("Enter the item name.");
    const it = { id: "c" + Date.now().toString(36), name, unit: S.f.f_niUnit || "kg", cat: S.f.f_niCat || "F", note: "", per: +S.f.f_niPrice > 0 ? r2(S.f.f_niPrice) : null, packQty: 1, packPrice: +S.f.f_niPrice > 0 ? r2(S.f.f_niPrice) : null };
    const rows = S.gro.items.map((i) => [i.id, i.name, i.unit, i.packQty, i.packPrice, i.note || "", i.cat]); rows.push([it.id, it.name, it.unit, 1, it.packPrice, "", it.cat]);
    try { await S.db.doc("cat/items").set({ items: rows }); S.gro.items.push(it); S.f.newItem = false; ["f_niName", "f_niPrice"].forEach((k) => delete S.f[k]); const last = S.f.po.lines[S.f.po.lines.length - 1]; if (last && !last.item) last.item = it.id; else S.f.po.lines.push({ item: it.id, qty: "" }); toast(`${name} added to the item list`); } catch (e) { toast(writeErr(e)); } drawModal(); };
  ACT.poSend = async () => { const p = S.f.po; if (!p.vendor) return toast("Choose the vendor."); if (!p.date) return toast("Choose the delivery date.");
    const lines = p.lines.filter((l) => l.item && +l.qty > 0).map((l) => { const it = item(l.item); return { id: l.item, name: it.name, unit: it.unit, qty: r2(l.qty), price: r2(priceFor(p.vendor, l.item).price) }; });
    if (!lines.length) return toast("Add at least one item with a quantity.");
    const id = `${p.date.replace(/-/g, "")}-${rid(4)}`; const d = { no: "PO-" + id.slice(2), vendor: p.vendor, vendorName: vName(p.vendor), by: S.uid, byName: (me().name || (S.me && S.me.name) || ""), deliverOn: p.date, createdAt: nowIso(), status: "sent", lines, estTotal: poTotal(lines), note: (p.note || "").trim(), history: [{ at: nowIso(), who: me().name || "", action: "Order sent to vendor" }] };
    S.busy = true; drawModal();
    try { await S.db.doc("po/" + id).set(d); S.gro.orders[id] = { id, ...d }; window.__drLog("Sent grocery order", { detail: `${d.no} · ${d.vendorName} · deliver ${fmtD(d.deliverOn)} · ${RM(d.estTotal)}`, ref: ["po/" + id] }); notify(id, "new"); toast(`${d.no} sent to ${d.vendorName}`); S.f = {}; S.openPO = id; openModal(poView); }
    catch (e) { toast(writeErr(e)); } finally { S.busy = false; render(); } };

  /* ---- order detail ---- */
  ACT.poOpen = (el) => { S.openPO = el.dataset.id; S.f = {}; openModal(poView); };
  function poView() {
    const o = S.gro.orders[S.openPO]; if (!o) return `<p>Order not found.</p>`; const sup = o.supply;
    const byId = {}; (sup ? sup.lines : []).forEach((l) => (byId[l.id || l.name] = l));
    const rows = o.lines.map((l) => { const s = byId[l.id]; const dq = s ? s.qty : null, dp = s ? s.price : null; const diff = s && (r2(dq) !== r2(l.qty) || r2(dp) !== r2(l.price));
      return `<tr${diff ? ' style="background:var(--bad-soft,#fde8e6)"' : ""}><td>${esc(l.name)}</td><td class="r num">${l.qty} ${esc(l.unit)}</td><td class="r num">${RM(l.price)}</td>${sup ? `<td class="r num"><b>${dq == null ? "—" : dq}</b></td><td class="r num">${dp == null ? "—" : RM(dp)}</td><td class="r num">${s ? RM(dq * dp) : RM(0)}</td>` : `<td class="r num">${RM(l.qty * l.price)}</td>`}</tr>`; }).join("");
    const extra = sup ? sup.lines.filter((l) => !o.lines.some((x) => x.id === l.id)).map((l) => `<tr style="background:var(--bad-soft,#fde8e6)"><td>${esc(l.name)} <span class="chip">added by vendor</span></td><td class="r">—</td><td class="r">—</td><td class="r num"><b>${l.qty}</b> ${esc(l.unit || "")}</td><td class="r num">${RM(l.price)}</td><td class="r num">${RM(l.qty * l.price)}</td></tr>`).join("") : "";
    const can = canOrder(); const st = o.status;
    return `<div class="row between"><div><h2>${esc(o.no)}</h2><p class="small muted">${esc(o.vendorName)} · deliver ${fmtD(o.deliverOn)} · ordered by ${esc(o.byName || "")} on ${fmtDT(o.createdAt)}</p></div><div class="row">${stChip(st)}<button class="btn ghost" data-act="close" aria-label="Close">✕</button></div></div>
    ${sup && sup.changed ? `<div class="banner bad"><div><b class="t">Vendor changed the items or prices</b><span class="small">Rows in red differ from what was ordered. Check the receipt before confirming.</span></div></div>` : ""}
    <div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Ordered</th><th class="r">Price</th>${sup ? '<th class="r">Delivered</th><th class="r">Vendor price</th><th class="r">Amount</th>' : '<th class="r">Amount</th>'}</tr></thead><tbody>${rows}${extra}</tbody>
    <tfoot><tr><td colspan="${sup ? 5 : 3}" class="r"><b>${sup ? "Delivered total" : "Estimated total"}</b></td><td class="r num"><b>${RM(sup ? sup.total : o.estTotal)}</b></td></tr>${sup ? `<tr><td colspan="5" class="r small muted">Ordered (estimate)</td><td class="r num small muted">${RM(o.estTotal)}</td></tr>` : ""}</tfoot></table></div>
    ${o.note ? `<p class="small"><b>Note to vendor:</b> ${esc(o.note)}</p>` : ""}
    ${sup ? `<div class="card" style="background:var(--sunk);gap:6px"><h3>Vendor's delivery record</h3><p class="small">Recorded ${fmtDT(sup.at)}${sup.note ? ` · “${esc(sup.note)}”` : ""}</p>${sup.receipt ? `<button class="btn sm" data-act="viewFile" data-id="${esc(sup.receipt.id)}" data-name="${esc(sup.receipt.name || "Receipt")}" data-type="${esc(sup.receipt.type || "")}">View receipt</button>` : `<span class="small muted">No receipt uploaded.</span>`}</div>` : ""}
    ${o.receive ? `<p class="small"><b>${o.receive.ok ? "Received" : "Problem reported"}</b> by ${esc(o.receive.byName || "")} · ${fmtDT(o.receive.at)}${o.receive.note ? ` · “${esc(o.receive.note)}”` : ""}</p>` : ""}
    ${can && st === "delivered" ? `<div class="card" style="gap:8px"><h3>Check the delivery</h3>${inp("f_rcvNote", "Note (optional, required for a problem)", "", { ph: "e.g. 2kg cili padi short, ayam not fresh" })}<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn gold" data-act="poReceive" data-ok="1">Confirm received</button><button class="btn danger" data-act="poReceive" data-ok="0">Report a problem</button></div></div>` : ""}
    ${can && st === "issue" ? `<div class="row"><button class="btn gold" data-act="poReceive" data-ok="1">Problem sorted — mark received</button></div>` : ""}
    ${can && ["sent", "accepted"].includes(st) ? `<div class="card" style="gap:8px"><h3>Cancel this order</h3>${inp("f_cxNote", "Reason", "", { ph: "e.g. ordered by mistake" })}<div><button class="btn danger sm" data-act="poCancel">Cancel order</button> <button class="btn sm ghost" data-act="poResend">Email vendor again</button></div></div>` : ""}
    <details><summary class="small">History</summary>${(o.history || []).slice().reverse().map((h) => `<div class="small">${fmtDT(h.at)} · <b>${esc(h.action)}</b>${h.who ? ` · ${esc(h.who)}` : ""}${h.note ? ` — “${esc(h.note)}”` : ""}</div>`).join("")}</details>`;
  }
  async function poUpdate(id, patch, logAction, event) {
    const o = S.gro.orders[id]; const hist = [...(o.history || []), { at: nowIso(), who: me().name || "", action: logAction, note: patch._note || "" }]; delete patch._note;
    await S.db.doc("po/" + id).update({ ...patch, history: hist }); Object.assign(o, patch, { history: hist }); window.__drLog(logAction, { detail: `${o.no} · ${o.vendorName}`, ref: ["po/" + id] }); if (event) notify(id, event);
  }
  ACT.poReceive = async (el) => { const ok = el.dataset.ok === "1"; const note = String(S.f.f_rcvNote || "").trim(); if (!ok && !note) return toast("Write what the problem is."); const id = S.openPO;
    try { await poUpdate(id, { status: ok ? "received" : "issue", receive: { at: nowIso(), by: S.uid, byName: me().name || "", ok, note }, _note: note }, ok ? "Confirmed delivery received" : "Reported a delivery problem", ok ? "received" : "issue"); toast(ok ? "Marked as received" : "Problem reported to the vendor"); } catch (e) { toast(writeErr(e)); } drawModal(); render(); };
  ACT.poCancel = async () => { const note = String(S.f.f_cxNote || "").trim(); if (!note) return toast("Write the reason for cancelling.");
    try { await poUpdate(S.openPO, { status: "cancelled", cancelled: { at: nowIso(), by: S.uid, note }, _note: note }, "Cancelled grocery order", "cancelled"); toast("Order cancelled; the vendor has been told."); } catch (e) { toast(writeErr(e)); } drawModal(); render(); };
  ACT.poResend = () => { notify(S.openPO, "new"); toast("Email sent to the vendor again."); };

  /* ---- owner: spend, vendors, items ---- */
  function deliveredLines(o) { return o.supply ? o.supply.lines : []; }
  function spendView() {
    const m = S.f.f_spM || todayStr().slice(0, 7); const os = Object.values(S.gro.orders).filter((o) => (o.deliverOn || "").startsWith(m) && ["delivered", "received", "issue"].includes(o.status));
    const byV = {}, byI = {}; let tot = 0; os.forEach((o) => { const t = o.supply ? o.supply.total : 0; tot += t; byV[o.vendorName] = (byV[o.vendorName] || 0) + t; deliveredLines(o).forEach((l) => { const k = l.name; byI[k] = byI[k] || { q: 0, amt: 0, unit: l.unit }; byI[k].q += +l.qty; byI[k].amt += l.qty * l.price; }); });
    const months = [...new Set(Object.values(S.gro.orders).map((o) => (o.deliverOn || "").slice(0, 7)).concat([todayStr().slice(0, 7)]))].filter(Boolean).sort().reverse();
    return `<div class="form" style="margin-top:8px">${sel("f_spM", "Month", months.map((x) => [x, monthName(x)]), m, { attrs: "data-rerender" })}</div>
    <div class="grid3"><div class="stat"><span class="v num">${RM(tot)}</span><span class="l">Spent (delivered)</span></div><div class="stat"><span class="v num">${os.length}</span><span class="l">Deliveries</span></div><div class="stat"><span class="v num">${Object.keys(byV).length}</span><span class="l">Vendors used</span></div></div>
    <h3>By vendor</h3><div class="tw"><table class="t"><tbody>${Object.entries(byV).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r num">${RM(v)}</td></tr>`).join("") || `<tr><td class="muted">Nothing delivered this month.</td></tr>`}</tbody></table></div>
    <h3>By item</h3><div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Avg price</th><th class="r">Amount</th></tr></thead><tbody>${Object.entries(byI).sort((a, b) => b[1].amt - a[1].amt).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r num">${r2(v.q)} ${esc(v.unit || "")}</td><td class="r num">${RM(v.q ? v.amt / v.q : 0)}</td><td class="r num">${RM(v.amt)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function vendorsView() {
    const vs = Object.values(S.gro.vendors); if (!vs.length) return `<div class="empty" style="margin-top:8px">No vendors yet. Vendors sign in on the website, register as "Vendor / Supplier" with their SSM number (or MyKad for freelancers), and you approve them in Users.</div>`;
    return `<div class="list" style="margin-top:8px">${vs.map((v) => { const n = Object.values(S.gro.orders).filter((o) => o.vendor === v.uid).length; const priced = Object.values(S.gro.prices[v.uid] || {}).filter((p) => p.price > 0).length;
      return `<div class="card" style="background:var(--sunk);gap:4px"><div class="row between"><b>${esc(v.bizName || v.name)}</b><span class="chip ${v.active === false ? "bad" : "ok"}">${v.active === false ? "Off" : "Active"}</span></div>
      <div class="small">${v.type === "company" ? `SSM ${esc(v.ssm || "—")}` : `Freelance · MyKad ${esc(v.ic || "—")}`} · ${esc(v.phone || "")} · ${esc(v.email || "")}</div><div class="small muted">Supplies: ${esc(v.supplies || "—")}${v.address ? ` · ${esc(v.address)}` : ""}${v.bank ? ` · ${esc(v.bank)} ${esc(v.account || "")}` : ""}</div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><span class="small">${n} orders · ${priced} prices set</span>${v.ssmCert ? `<button class="btn sm" data-act="viewFile" data-id="${esc(v.ssmCert.id)}" data-name="SSM certificate" data-type="${esc(v.ssmCert.type || "")}">SSM certificate</button>` : `<span class="chip warn">SSM certificate not uploaded</span>`}<button class="btn sm ghost" data-act="vendToggle" data-uid="${esc(v.uid)}">${v.active === false ? "Turn on" : "Turn off"}</button></div></div>`; }).join("")}</div>`;
  }
  ACT.vendToggle = async (el) => { const v = S.gro.vendors[el.dataset.uid]; try { await S.db.doc("vend/" + v.uid).update({ active: v.active === false }); toast(v.active === false ? "Vendor turned on" : "Vendor turned off — can't be chosen for new orders"); } catch (e) { toast(writeErr(e)); } };
  function itemsView() {
    const last = {}; Object.values(S.gro.orders).filter((o) => o.supply).sort((a, b) => (a.deliverOn || "").localeCompare(b.deliverOn || "")).forEach((o) => o.supply.lines.forEach((l) => (last[l.id] = { price: l.price, v: o.vendorName, d: o.deliverOn })));
    const q = (S.f.f_itQ || "").toLowerCase();
    return `<div class="form" style="margin-top:8px">${inp("f_itQ", "Search items", "", { ph: "e.g. ayam" })}</div><div class="tw"><table class="t"><thead><tr><th>Item</th><th>Unit</th><th class="r">Target / unit</th><th class="r">Best vendor price</th><th class="r">Last bought</th></tr></thead><tbody>
    ${S.gro.items.filter((i) => !q || i.name.toLowerCase().includes(q)).map((i) => { const vp = Object.entries(S.gro.prices).map(([u, ps]) => [u, ps[i.id]]).filter(([, p]) => p && p.price > 0).sort((a, b) => a[1].price - b[1].price)[0]; const lb = last[i.id];
      return `<tr><td>${esc(i.name)}<div class="tiny muted">${esc(CATN[i.cat] || "")}${i.note ? " · " + esc(i.note) : ""}</div></td><td>${esc(i.unit)}</td><td class="r num">${i.per ? RM(i.per) : "—"}</td><td class="r num">${vp ? `${RM(vp[1].price)}<div class="tiny muted">${esc(vName(vp[0]))}</div>` : "—"}</td><td class="r num">${lb ? `${RM(lb.price)}${i.per && lb.price > i.per ? ' <span class="chip bad">above target</span>' : ""}<div class="tiny muted">${esc(lb.v)} · ${fmtD(lb.d)}</div>` : "—"}</td></tr>`; }).join("")}</tbody></table></div>`;
  }
  document.addEventListener("input", (e) => { if (e.target.id === "f_itQ") { clearTimeout(S._iq); S._iq = setTimeout(render, 300); } });

  /* ======================= WIRING: tabs, staff nav, views ======================= */
  const _drawAdminTabs = drawAdminTabs;
  drawAdminTabs = function () { _drawAdminTabs(); if (!S.isOwner) return; startGro(); const chk = Object.values(S.gro.orders).filter((o) => o.status === "delivered" || o.status === "issue").length;
    const add = (k, l, c) => `<button class="tab" data-act="tab" data-k="${k}" aria-current="${S.tab === k}">${l}${c ? `<span class="cnt">${c}</span>` : ""}</button>`;
    const box = $("#tabsIn"); const st = box.querySelector('[data-k="map"]'); const html = add("groceries", "Groceries", chk) + add("activity", "Activity");
    if (st) st.insertAdjacentHTML("beforebegin", html); else box.insertAdjacentHTML("beforeend", html); };
  const CART = '<svg viewBox="0 0 24 24"><path d="M3 4h2l2.4 11h11l2-8H6.2"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/></svg>';
  const _drawStaffNav = drawStaffNav;
  drawStaffNav = function () { _drawStaffNav(); if (!canOrder() || S.viewAs) return; startGro(); $("#bnavIn").insertAdjacentHTML("beforeend", `<button data-act="stab" data-k="order" aria-current="${S.stab === "order"}">${CART}Order</button>`); };
  const _staffView = staffView;
  staffView = function () {
    const banner = S.viewAs ? `<div class="banner info" style="position:sticky;top:0;z-index:5"><div><b class="t">Viewing as ${esc(nameOf(S.viewAs.uid))} — view only</b><span class="small">This is exactly what they see. Buttons won't change anything.</span></div><button class="btn sm gold" data-act="exitViewAs">Exit</button></div>` : "";
    if (S.stab === "order" && canOrder() && !S.viewAs) return banner + groStaffView();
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

/* Dapur Rajawali — supplier (vendor) portal. Started by shim.js for members with role "vendor".
   Vendors see only their own orders, price list, profile and activity (enforced by database rules). */
(function () {
  "use strict";
  const r2 = (x) => Math.round((+x || 0) * 100) / 100;
  const nowIso = () => new Date().toISOString();
  const CATN = { F: "Fresh & eggs", D: "Dry goods", S: "Spices & sauces", M: "Drinks", O: "Other" };
  const ST = { sent: ["New — please accept", "warn"], accepted: ["Accepted — to deliver", "info"], delivered: ["Delivered — waiting for check", "gold"], received: ["Received by Dapur Rajawali", "ok"], issue: ["Problem reported", "bad"], cancelled: ["Cancelled", ""] };
  const stChip = (s) => `<span class="chip ${(ST[s] || ["", ""])[1]}">${(ST[s] || [s])[0]}</span>`;
  const V = { tab: "orders", orders: {}, items: [], prices: {}, prof: null, logs: null, open: null, del: null, seen: null, busy: false };
  let sb, ME, db, assets;

  function act(name, fn) { fn.__w = true; ACT[name] = fn; }
  async function log(action, extra) { window.__drLog && window.__drLog(action, extra); V.logs = null; }
  async function notify(id, event) { try { const r = await sb.functions.invoke("send-mail", { body: { kind: "po_event", id, event } }); if (r.error) throw r.error; } catch (_) { toast("Saved. The email to Dapur Rajawali didn't send."); } }
  function vErr(e) { return e && e.code === "invalid_argument" ? "You don't have permission to change this order." : "Couldn't save. Check your connection and try again."; }

  /* ---------------- render ---------------- */
  function vRender() {
    const view = document.getElementById("view"); if (!view) return;
    const os = Object.values(V.orders); const newN = os.filter((o) => o.status === "sent").length; const issueN = os.filter((o) => o.status === "issue").length;
    const p = V.prof || {}; const name = p.bizName || ME.vendor && ME.vendor.bizName || ME.name || "Supplier";
    const tabs = [["orders", "Orders", newN + issueN], ["prices", "My prices"], ["profile", "Business profile"], ["activity", "Activity"]];
    view.innerHTML = `<div class="card"><div class="row between"><div><h2>${esc(name)}</h2><p class="small muted">Supplier portal · Dapur Rajawali. You see only orders sent to you.</p></div>${p.active === false ? '<span class="chip bad">Not active — the owner has paused your account</span>' : '<span class="chip ok">Active supplier</span>'}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap">${tabs.map(([k, l, c]) => `<button class="btn sm ${V.tab === k ? "gold" : "ghost"}" data-act="vTab" data-k="${k}">${l}${c ? ` <b class="cnt" style="background:var(--bad,#c0392b);color:#fff;border-radius:999px;padding:0 6px">${c}</b>` : ""}</button>`).join("")}</div></div>
      ${V.tab === "prices" ? pricesView() : V.tab === "profile" ? profileView() : V.tab === "activity" ? activityView() : ordersView()}`;
    if (modalRender) drawModal();
  }
  act("vTab", (el) => { V.tab = el.dataset.k; S.f = {}; vRender(); window.scrollTo(0, 0); });

  /* ---------------- orders ---------------- */
  function ordersView() {
    if (!V.ready) return `<div class="loader">Loading your orders…</div>`;
    const t = todayStr(), tm = addDays(t, 1);
    const os = Object.values(V.orders).sort((a, b) => (a.deliverOn || "").localeCompare(b.deliverOn || ""));
    const todo = os.filter((o) => ["sent", "accepted", "issue"].includes(o.status));
    const wait = os.filter((o) => o.status === "delivered");
    const done = os.filter((o) => ["received", "cancelled"].includes(o.status)).reverse().slice(0, 40);
    const card = (o) => `<button class="item" data-act="vOpen" data-id="${esc(o.id)}" style="text-align:left;width:100%"><div class="av" style="font-size:.75rem">${o.deliverOn === tm ? "ESOK" : o.deliverOn === t ? "HARI INI" : esc(fmtD(o.deliverOn).split(" ").slice(0, 2).join(" "))}</div>
      <div style="flex:1;min-width:0"><b>${esc(o.no)}</b><div class="small muted">Deliver ${fmtD(o.deliverOn)} · ${(o.lines || []).length} items · from ${esc(o.byName || "Dapur Rajawali")}</div></div>
      <div style="text-align:right">${stChip(o.status)}<div class="small num">${RM(o.supply ? o.supply.total : o.estTotal)}</div></div></button>`;
    const tmList = todo.filter((o) => o.deliverOn === tm);
    return `${tmList.length ? `<div class="banner info"><div><b class="t">To deliver tomorrow (${fmtD(tm)}): ${tmList.length} order${tmList.length > 1 ? "s" : ""}</b><span class="small">${esc(tmList.map((o) => o.no).join(", "))}</span></div></div>` : ""}
      <div class="card"><h3>To do</h3><p class="small muted">Accept new orders, then after delivering, record what you actually supplied. If anything is different from the order (item, quantity or price), you must upload the receipt.</p><div class="list">${todo.map(card).join("") || `<div class="empty">Nothing to deliver right now.</div>`}</div></div>
      ${wait.length ? `<div class="card"><h3>Delivered — waiting for Dapur Rajawali to check</h3><div class="list">${wait.map(card).join("")}</div></div>` : ""}
      <div class="card"><h3>Past orders</h3><div class="list">${done.map(card).join("") || `<div class="empty">No past orders yet.</div>`}</div></div>`;
  }
  act("vOpen", (el) => { V.open = el.dataset.id; V.del = null; S.f = {}; openModal(orderModal); });
  function orderModal() {
    const o = V.orders[V.open]; if (!o) return `<p>Order not found.</p><button class="btn" data-act="close">Close</button>`;
    if (V.del) return deliveryForm(o);
    const sup = o.supply; const sById = {}; (sup ? sup.lines : []).forEach((l) => (sById[l.id] = l));
    const rows = o.lines.map((l) => { const s = sById[l.id]; const diff = s && (r2(s.qty) !== r2(l.qty) || r2(s.price) !== r2(l.price));
      return `<tr${diff ? ' style="background:var(--bad-soft,#fde8e6)"' : ""}><td>${esc(l.name)}</td><td class="r num"><b>${l.qty}</b> ${esc(l.unit)}</td><td class="r num">${RM(l.price)}</td>${sup ? `<td class="r num">${s ? s.qty : 0}</td><td class="r num">${s ? RM(s.price) : "—"}</td>` : ""}</tr>`; }).join("");
    const extra = sup ? sup.lines.filter((l) => !o.lines.some((x) => x.id === l.id)).map((l) => `<tr style="background:var(--bad-soft,#fde8e6)"><td>${esc(l.name)} <span class="chip">extra</span></td><td class="r">—</td><td class="r">—</td><td class="r num">${l.qty} ${esc(l.unit || "")}</td><td class="r num">${RM(l.price)}</td></tr>`).join("") : "";
    const st = o.status;
    return `<div class="row between"><div><h2>${esc(o.no)}</h2><p class="small muted">Deliver on <b>${fmtD(o.deliverOn)}</b> · ordered by ${esc(o.byName || "")} · ${fmtDT(o.createdAt)}</p></div><div class="row">${stChip(st)}<button class="btn ghost" data-act="close" aria-label="Close">✕</button></div></div>
      ${st === "cancelled" ? `<div class="banner bad"><div><b class="t">This order was cancelled</b><span class="small">${esc((o.cancelled || {}).note || "")}</span></div></div>` : ""}
      ${st === "issue" ? `<div class="banner bad"><div><b class="t">Dapur Rajawali reported a problem</b><span class="small">${esc((o.receive || {}).note || "")}</span></div></div>` : ""}
      <div class="tw"><table class="t"><thead><tr><th>Item</th><th class="r">Ordered</th><th class="r">Price</th>${sup ? '<th class="r">You supplied</th><th class="r">Your price</th>' : ""}</tr></thead><tbody>${rows}${extra}</tbody>
      <tfoot><tr><td colspan="${sup ? 4 : 2}" class="r"><b>${sup ? "Your total" : "Estimated total"}</b></td><td class="r num"><b>${RM(sup ? sup.total : o.estTotal)}</b></td></tr></tfoot></table></div>
      ${o.note ? `<p class="small"><b>Note from Dapur Rajawali:</b> ${esc(o.note)}</p>` : ""}
      ${sup && sup.receipt ? `<button class="btn sm" data-act="viewFile" data-id="${esc(sup.receipt.id)}" data-name="Receipt ${esc(o.no)}" data-type="${esc(sup.receipt.type || "")}">View my receipt</button>` : ""}
      <div class="row" style="gap:8px;flex-wrap:wrap">
        ${st === "sent" ? `<button class="btn gold" data-act="vAccept">Accept order</button>` : ""}
        ${["sent", "accepted", "issue"].includes(st) ? `<button class="btn ${st === "sent" ? "" : "gold"}" data-act="vDeliver">${st === "issue" ? "Update delivery record" : "Record delivery"}</button>` : ""}
        ${st === "delivered" ? `<button class="btn ghost" data-act="vDeliver">Correct my delivery record</button>` : ""}
      </div>
      <details><summary class="small">History</summary>${(o.history || []).slice().reverse().map((h) => `<div class="small">${fmtDT(h.at)} · <b>${esc(h.action)}</b>${h.who ? ` · ${esc(h.who)}` : ""}${h.note ? ` — “${esc(h.note)}”` : ""}</div>`).join("")}</details>`;
  }
  async function poUpdate(o, patch, action, note) {
    const hist = [...(o.history || []), { at: nowIso(), who: (V.prof && V.prof.bizName) || ME.name || "Vendor", action, note: note || "" }];
    await db.doc("po/" + o.id).update({ ...patch, history: hist, vendor: ME.app_uid }); Object.assign(o, patch, { history: hist });
    log(action, { detail: `${o.no} · deliver ${fmtD(o.deliverOn)}`, ref: ["po/" + o.id] });
  }
  act("vAccept", async () => { const o = V.orders[V.open]; try { await poUpdate(o, { status: "accepted", acceptedAt: nowIso() }, "Accepted order"); notify(o.id, "accepted"); toast("Order accepted. Dapur Rajawali has been told."); } catch (e) { toast(vErr(e)); } drawModal(); vRender(); });

  /* ---- record delivery ---- */
  act("vDeliver", () => { const o = V.orders[V.open]; const prev = o.supply;
    const byId = {}; (prev ? prev.lines : []).forEach((l) => (byId[l.id] = l));
    V.del = { lines: o.lines.map((l) => ({ id: l.id, name: l.name, unit: l.unit, oq: l.qty, op: l.price, qty: byId[l.id] ? byId[l.id].qty : prev ? 0 : l.qty, price: byId[l.id] ? byId[l.id].price : l.price })),
      extra: prev ? prev.lines.filter((l) => !o.lines.some((x) => x.id === l.id)).map((l) => ({ ...l })) : [], note: prev ? prev.note || "" : "", receipt: prev ? prev.receipt || null : null };
    drawModal(); });
  const delLines = () => V.del.lines.map((l) => ({ id: l.id, name: l.name, unit: l.unit, qty: r2(l.qty), price: r2(l.price) })).filter((l) => l.qty > 0)
    .concat(V.del.extra.filter((l) => String(l.name || "").trim() && +l.qty > 0).map((l) => ({ id: l.id, name: String(l.name).trim(), unit: l.unit || "", qty: r2(l.qty), price: r2(l.price) })));
  const delChanged = () => V.del.lines.some((l) => r2(l.qty) !== r2(l.oq) || r2(l.price) !== r2(l.op)) || V.del.extra.some((l) => String(l.name || "").trim() && +l.qty > 0);
  const delTotal = () => r2(delLines().reduce((n, l) => n + l.qty * l.price, 0));
  function deliveryForm(o) {
    const d = V.del; const ch = delChanged();
    const rows = d.lines.map((l, i) => { const diff = r2(l.qty) !== r2(l.oq) || r2(l.price) !== r2(l.op);
      return `<tr data-row="${i}"${diff ? ' style="background:var(--bad-soft,#fde8e6)"' : ""}><td>${esc(l.name)}<div class="tiny muted">Ordered ${l.oq} ${esc(l.unit)} @ ${RM(l.op)}</div></td>
        <td style="width:96px"><input type="number" min="0" step="0.01" data-vd="qty" data-i="${i}" value="${esc(l.qty)}" style="width:100%" aria-label="Quantity supplied"></td><td class="small">${esc(l.unit)}</td>
        <td style="width:104px"><input type="number" min="0" step="0.01" data-vd="price" data-i="${i}" value="${esc(l.price)}" style="width:100%" aria-label="Price per unit"></td></tr>`; }).join("");
    const ex = d.extra.map((l, i) => `<tr style="background:var(--bad-soft,#fde8e6)"><td><input data-vx="name" data-i="${i}" value="${esc(l.name || "")}" placeholder="Item name" style="width:100%"></td><td><input type="number" min="0" step="0.01" data-vx="qty" data-i="${i}" value="${esc(l.qty || "")}" style="width:100%"></td><td><input data-vx="unit" data-i="${i}" value="${esc(l.unit || "")}" placeholder="kg" style="width:56px"></td><td><input type="number" min="0" step="0.01" data-vx="price" data-i="${i}" value="${esc(l.price || "")}" style="width:100%"></td><td><button class="btn sm ghost" data-act="vDelExtra" data-i="${i}" aria-label="Remove">✕</button></td></tr>`).join("");
    return `<div class="row between"><div><h2>Record delivery · ${esc(o.no)}</h2><p class="small muted">Enter what you actually supplied for ${fmtD(o.deliverOn)}. Set quantity 0 for anything you didn't send.</p></div><button class="btn ghost" data-act="vDelBack" aria-label="Back">✕</button></div>
      <div class="tw"><table class="t"><thead><tr><th>Item</th><th>Qty supplied</th><th>Unit</th><th>Price / unit (RM)</th><th></th></tr></thead><tbody>${rows}${ex}</tbody></table></div>
      <div><button class="btn sm ghost" data-act="vAddExtra">+ Item not in the order (substitute / extra)</button></div>
      <div id="vChanged">${ch ? `<div class="banner bad"><div><b class="t">Different from the order</b><span class="small">Upload the receipt / invoice so Dapur Rajawali can check the change.</span></div></div>` : `<div class="banner ok"><div><b class="t">Matches the order</b><span class="small">Receipt is optional, but please upload it if you have one.</span></div></div>`}</div>
      <label class="fld full"><span>Receipt / invoice ${ch ? '<b class="req">*</b>' : "(optional)"}</span><input type="file" id="vRcptFile" accept="image/*,application/pdf"></label>
      ${d.receipt ? `<div class="row" style="gap:8px"><span class="chip ok">Uploaded: ${esc(d.receipt.name || "receipt")}</span><button class="btn sm ghost" data-act="viewFile" data-id="${esc(d.receipt.id)}" data-name="Receipt" data-type="${esc(d.receipt.type || "")}">View</button></div>` : ""}
      ${V.uploading ? `<div class="small muted">Uploading…</div>` : ""}
      <label class="fld full"><span>Note ${ch ? "(why it's different)" : "(optional)"}</span><input data-vn="1" value="${esc(d.note)}" placeholder="e.g. cili padi out of stock, sent cili merah instead"></label>
      <div class="row between"><b>Total <span id="vTot">${RM(delTotal())}</span></b><span class="small muted">Ordered estimate ${RM(o.estTotal)}</span></div>
      <div class="row"><button class="btn gold" data-act="vDelSave" ${V.busy || V.uploading ? "disabled" : ""}>Submit delivery</button><button class="btn ghost" data-act="vDelBack">Back</button></div>`;
  }
  function liveUpdate() { const t = document.getElementById("vTot"); if (t) t.textContent = RM(delTotal()); }
  document.addEventListener("input", (e) => { const t = e.target; if (!V.del || !t.dataset) return;
    if (t.dataset.vd) { V.del.lines[+t.dataset.i][t.dataset.vd] = t.value; liveUpdate(); }
    else if (t.dataset.vx) { V.del.extra[+t.dataset.i][t.dataset.vx] = t.value; liveUpdate(); }
    else if (t.dataset.vn) V.del.note = t.value; });
  document.addEventListener("change", async (e) => { const t = e.target; if (!V.del || !t.dataset) return;
    if (t.dataset.vd || t.dataset.vx) { drawModal(); return; }
    if (t.id === "vRcptFile" && t.files && t.files[0]) { const f = t.files[0]; if (f.size > 10 * 1024 * 1024) return toast("File is too big (max 10 MB).");
      V.uploading = true; drawModal(); try { const up = await assets.upload(f); V.del.receipt = { id: up.id, name: f.name, type: up.contentType, size: up.sizeBytes, at: nowIso() }; toast("Receipt uploaded"); } catch (_) { toast("Couldn't upload. Try a smaller file or a photo."); } V.uploading = false; drawModal(); } });
  act("vAddExtra", () => { V.del.extra.push({ id: "x" + Date.now().toString(36), name: "", qty: "", unit: "", price: "" }); drawModal(); });
  act("vDelExtra", (el) => { V.del.extra.splice(+el.dataset.i, 1); drawModal(); });
  act("vDelBack", () => { V.del = null; drawModal(); });
  act("vDelSave", async () => { const o = V.orders[V.open]; const d = V.del; const lines = delLines(); const ch = delChanged();
    if (!lines.length) return toast("Enter at least one item you supplied.");
    if (lines.some((l) => l.price <= 0)) return toast("Enter the price for every item you supplied.");
    if (ch && !d.receipt) return toast("What you supplied is different from the order. Upload the receipt first.");
    if (ch && !String(d.note || "").trim()) return toast("Write a short note on why it's different.");
    const supply = { lines, total: r2(lines.reduce((n, l) => n + l.qty * l.price, 0)), changed: ch, receipt: d.receipt || null, note: String(d.note || "").trim(), at: nowIso() };
    V.busy = true; drawModal();
    try { const again = !!o.supply; await poUpdate(o, { status: "delivered", supply }, again ? "Updated delivery record" : ch ? "Recorded delivery (changed from order)" : "Recorded delivery", supply.note); notify(o.id, "delivered"); V.del = null; toast("Delivery recorded. Dapur Rajawali has been notified."); }
    catch (e) { toast(vErr(e)); } finally { V.busy = false; drawModal(); vRender(); } });

  /* ---------------- price list ---------------- */
  function pricesView() {
    if (!V.items.length) return `<div class="loader">Loading items…</div>`;
    const q = (S.f.f_vpQ || "").toLowerCase(); const groups = {};
    V.items.filter((i) => !q || i.name.toLowerCase().includes(q)).forEach((i) => (groups[i.cat || "O"] = groups[i.cat || "O"] || []).push(i));
    const set = Object.values(V.prices).filter((p) => p.price > 0).length;
    return `<div class="card"><div class="row between"><div><h3>My prices</h3><p class="small muted">Your price per unit for each item you supply. Dapur Rajawali sees these when ordering. ${set} item${set === 1 ? "" : "s"} priced.</p></div><button class="btn gold" data-act="vPriceSave" ${V.busy ? "disabled" : ""}>Save prices</button></div>
      <div class="form">${inp("f_vpQ", "Search", "", { ph: "e.g. bawang" })}</div>
      ${Object.entries(groups).map(([c, arr]) => `<h3 style="margin-top:6px">${esc(CATN[c] || c)}</h3><div class="tw"><table class="t"><thead><tr><th>Item</th><th>Unit</th><th>My price (RM / unit)</th><th>I supply this</th></tr></thead><tbody>
        ${arr.sort((a, b) => a.name.localeCompare(b.name)).map((i) => { const p = V.prices[i.id] || {}; return `<tr><td>${esc(i.name)}${i.note ? `<div class="tiny muted">${esc(i.note)}</div>` : ""}</td><td>${esc(i.unit)}</td>
          <td style="width:120px"><input type="number" min="0" step="0.01" data-vp="${esc(i.id)}" value="${p.price > 0 ? esc(p.price) : ""}" placeholder="—" style="width:100%"></td><td><input type="checkbox" data-va="${esc(i.id)}" ${p.avail !== false && p.price > 0 ? "checked" : ""}></td></tr>`; }).join("")}</tbody></table></div>`).join("")}
      <div><button class="btn gold" data-act="vPriceSave" ${V.busy ? "disabled" : ""}>Save prices</button></div></div>`;
  }
  document.addEventListener("input", (e) => { const t = e.target; if (t.dataset && t.dataset.vp) { const p = (V.prices[t.dataset.vp] = V.prices[t.dataset.vp] || {}); p.price = t.value === "" ? 0 : +t.value; p._d = 1; }
    if (t.id === "f_vpQ") { clearTimeout(V._q); V._q = setTimeout(vRender, 300); } });
  document.addEventListener("change", (e) => { const t = e.target; if (t.dataset && t.dataset.va) { const p = (V.prices[t.dataset.va] = V.prices[t.dataset.va] || {}); p.avail = t.checked; p._d = 1; } });
  act("vPriceSave", async () => { const items = {}; let n = 0;
    for (const [id, p] of Object.entries(V.prices)) { if (!(+p.price > 0)) continue; items[id] = { price: r2(p.price), avail: p.avail !== false, at: p._d ? nowIso() : p.at || nowIso() }; n++; }
    V.busy = true; vRender();
    try { await db.doc(`vend/${ME.app_uid}/prices`).set({ items, updatedAt: nowIso() }); Object.values(V.prices).forEach((p) => delete p._d); log("Updated price list", { detail: `${n} items priced` }); toast("Prices saved"); } catch (e) { toast(vErr(e)); } finally { V.busy = false; vRender(); } });

  /* ---------------- profile ---------------- */
  function profileView() {
    const p = V.prof || ME.vendor || {}; const co = p.type === "company";
    return `<div class="card"><h3>Business profile</h3><p class="small muted">${co ? "Registered business (SSM)" : "Freelance supplier"} · approved by Dapur Rajawali. Your SSM / MyKad number can only be changed by the owner.</p>
      <div class="form"><label class="fld"><span>${co ? "Business name" : "Name"}</span><input value="${esc(p.bizName || p.name || "")}" disabled></label>
      <label class="fld"><span>${co ? "SSM registration no." : "MyKad no."}</span><input value="${esc(co ? p.ssm || "" : p.ic || "")}" disabled></label>
      ${inp("f_vPhone", "Phone", p.phone || ME.phone || "")}${inp("f_vSup", "What you supply", p.supplies || "")}${inp("f_vAddr", "Address", p.address || "", { full: 1 })}${inp("f_vBank", "Bank", p.bank || "")}${inp("f_vAcc", "Account no.", p.account || "")}</div>
      <div class="row"><button class="btn gold" data-act="vProfSave" ${V.busy ? "disabled" : ""}>Save</button></div></div>
      ${co ? `<div class="card"><h3>SSM certificate</h3><p class="small muted">Upload your SSM registration certificate (Form 9 / Form D / e-Info). Photo or PDF.</p>${p.ssmCert ? `<div class="row" style="gap:8px"><span class="chip ok">Uploaded ${fmtD(p.ssmCert.at)}</span><button class="btn sm" data-act="viewFile" data-id="${esc(p.ssmCert.id)}" data-name="SSM certificate" data-type="${esc(p.ssmCert.type || "")}">View</button></div>` : `<span class="chip warn">Not uploaded yet</span>`}
        <label class="fld full"><span>${p.ssmCert ? "Replace" : "Upload"} certificate</span><input type="file" id="vSsmFile" accept="image/*,application/pdf"></label></div>` : ""}`;
  }
  act("vProfSave", async () => { const patch = { phone: String(S.f.f_vPhone ?? (V.prof || {}).phone ?? "").trim(), supplies: String(S.f.f_vSup ?? (V.prof || {}).supplies ?? "").trim(), address: String(S.f.f_vAddr ?? (V.prof || {}).address ?? "").trim(), bank: String(S.f.f_vBank ?? (V.prof || {}).bank ?? "").trim(), account: String(S.f.f_vAcc ?? (V.prof || {}).account ?? "").trim() };
    if (!patch.supplies) return toast("Tell us what you supply."); V.busy = true; vRender();
    try { await db.doc("vend/" + ME.app_uid).update(patch); Object.assign(V.prof, patch); log("Updated business profile"); toast("Saved"); } catch (e) { toast(vErr(e)); } finally { V.busy = false; vRender(); } });
  document.addEventListener("change", async (e) => { const t = e.target; if (t.id !== "vSsmFile" || !t.files || !t.files[0]) return; const f = t.files[0]; if (f.size > 10 * 1024 * 1024) return toast("File is too big (max 10 MB).");
    try { const up = await assets.upload(f); const cert = { id: up.id, name: f.name, type: up.contentType, at: nowIso() }; await db.doc("vend/" + ME.app_uid).update({ ssmCert: cert }); V.prof.ssmCert = cert; log("Uploaded SSM certificate"); toast("SSM certificate uploaded"); } catch (_) { toast("Couldn't upload. Try a smaller file or a photo."); } vRender(); });

  /* ---------------- activity ---------------- */
  async function loadLogs() { if (V.logs) return; V.logs = []; const { data } = await sb.from("docs").select("data").eq("parent", "log").order("updated_at", { ascending: false }).limit(100); V.logs = (data || []).map((r) => r.data); vRender(); }
  function activityView() { loadLogs(); const L = V.logs;
    return `<div class="card"><h3>My activity</h3><p class="small muted">Only you and the Dapur Rajawali owner can see this.</p>${!L || !L.length ? `<div class="empty">${L ? "No activity yet." : "Loading…"}</div>` : `<div class="tw"><table class="t"><tbody>${L.map((x) => `<tr><td class="small num" style="white-space:nowrap">${fmtDT(x.at)}</td><td>${esc(x.action)}${x.detail ? `<div class="tiny muted">${esc(x.detail)}</div>` : ""}</td><td class="small">${x.by === ME.app_uid ? "" : esc(x.byName || "")}</td></tr>`).join("")}</tbody></table></div>`}</div>`; }

  /* ---------------- start ---------------- */
  window.__vendorStart = async function (client, me) {
    sb = client; ME = me; db = await window.claude.use("db"); assets = await window.claude.use("assets");
    try { $("#logoImg").src = LOGO; } catch (_) {}
    render = vRender; // the app's render() now draws the supplier portal
    if (ME.status !== "approved") return;
    db.collection("po").onSnapshot((q) => { const o = {}; q.docs.forEach((d) => (o[d.id] = { id: d.id, ...d.data() }));
      const newIds = Object.keys(o).filter((id) => o[id].status === "sent");
      if (V.seen) { const fresh = newIds.filter((id) => !V.seen.has(id)); if (fresh.length) toast(`New order: ${fresh.map((id) => o[id].no).join(", ")}`); }
      V.seen = new Set(newIds); V.orders = o; V.ready = true; softRender(); }, (e) => console.error(e));
    db.doc("cat/items").onSnapshot((s) => { const d = s.exists ? s.data() : {}; V.items = (d.items || []).map((r) => (Array.isArray(r) ? { id: r[0], name: r[1], unit: r[2], note: r[5], cat: r[6] } : r)); softRender(); }, (e) => console.error(e));
    db.doc(`vend/${ME.app_uid}/prices`).onSnapshot((s) => { if (Object.values(V.prices).some((p) => p._d)) return; const it = (s.exists && s.data().items) || {}; V.prices = JSON.parse(JSON.stringify(it)); softRender(); }, (e) => console.error(e));
    db.doc(`vend/${ME.app_uid}`).onSnapshot((s) => { V.prof = s.exists ? s.data() : Object.assign({}, ME.vendor || {}, { name: ME.name }); softRender(); }, (e) => console.error(e));
    setInterval(() => { if (!document.hidden) db.collection("po").get().then((q) => { const o = {}; q.docs.forEach((d) => (o[d.id] = { id: d.id, ...d.data() })); V.orders = o; softRender(); }).catch(() => {}); }, 60000);
    vRender();
  };
})();

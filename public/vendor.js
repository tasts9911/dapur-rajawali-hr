/* Dapur Rajawali — supplier (vendor) portal. Started by shim.js for members with role "vendor".
   Vendors see only their own orders, price list, profile and activity (enforced by database rules). */
(function () {
  "use strict";
  const r2 = (x) => Math.round((+x || 0) * 100) / 100;
  const nowIso = () => new Date().toISOString();
  const CATN = { V: "Sayur & herba", B: "Buah", A: "Ayam, daging & telur", L: "Ikan & makanan laut", K: "Barang kering", R: "Rempah, sos & perasa", S: "Susu, santan & sejuk beku", M: "Minuman & ais", P: "Pembungkusan & pakai buang", G: "Gas memasak", C: "Bahan pencuci", O: "Lain-lain", F: "Fresh & eggs", D: "Dry goods" };
  const VD = () => window.__drVend || { SUPPLY_CATS: [], PAY_TERMS: [], VTYPE: {}, catName: (k) => k, termName: (t) => t || "COD" };
  const mmm = (d) => (d ? new Date(d.slice(0, 10) + "T00:00").toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "");
  const payable = (o) => ["delivered", "received", "issue"].includes(o.status);
  const isPaid = (o) => o.payment && o.payment.status === "paid";
  const dueOf = (o) => { const t = o.terms || (V.prof && V.prof.terms) || "COD"; return addDays(o.deliverOn, t === "COD" ? 0 : +t || 0); };
  function payChip(o) { if (!payable(o)) return ""; if (isPaid(o)) return `<span class="chip ok">Paid ${fmtD(o.payment.date)}</span>`; const due = dueOf(o); return due < todayStr() ? `<span class="chip bad">Payment overdue · due ${fmtD(due)}</span>` : `<span class="chip warn">Unpaid · due ${fmtD(due)}</span>`; }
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
    const unpaidN = os.filter((o) => payable(o) && !isPaid(o)).length;
    const tabs = [["orders", "Orders", newN + issueN], ["payments", "Payments", unpaidN], ["prices", "My prices"], ["profile", "Business profile"], ["activity", "Activity"]];
    view.innerHTML = `<div class="card"><div class="row between"><div><h2>${esc(name)}</h2><p class="small muted">Supplier portal · Dapur Rajawali. You see only orders sent to you.</p></div>${p.active === false ? '<span class="chip bad">Not active — the owner has paused your account</span>' : '<span class="chip ok">Active supplier</span>'}</div>
      <div class="row" style="gap:6px;flex-wrap:wrap">${tabs.map(([k, l, c]) => `<button class="btn sm ${V.tab === k ? "gold" : "ghost"}" data-act="vTab" data-k="${k}">${l}${c ? ` <b class="cnt" style="background:var(--bad,#c0392b);color:#fff;border-radius:999px;padding:0 6px">${c}</b>` : ""}</button>`).join("")}</div></div>
      ${V.tab === "payments" ? paymentsView() : V.tab === "prices" ? pricesView() : V.tab === "profile" ? profileView() : V.tab === "activity" ? activityView() : ordersView()}`;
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
      <div style="flex:1;min-width:0"><b>${esc(o.no)}</b><div class="small muted">Deliver ${fmtD(o.deliverOn)} · ${(o.lines || []).length} item${(o.lines || []).length === 1 ? "" : "s"} · from ${esc(o.byName || "Dapur Rajawali")}</div></div>
      <div style="text-align:right">${stChip(o.status)}${payChip(o)}${o.supply || o.estTotal > 0 ? `<div class="small num">${RM(o.supply ? o.supply.total : o.estTotal)}</div>` : ""}</div></button>`;
    const tmList = todo.filter((o) => o.deliverOn === tm);
    return `${tmList.length ? `<div class="banner info"><div><b class="t">To deliver tomorrow (${fmtD(tm)}): ${tmList.length} order${tmList.length > 1 ? "s" : ""}</b><span class="small">${esc(tmList.map((o) => o.no).join(", "))}</span></div></div>` : ""}
      <div class="card"><h3>To do</h3><p class="small muted">1. Open a new order and press <b>Accept</b>. 2. After delivering, press <b>Deliver</b>: confirm the quantity of each item (or correct it), key in the amount, and add photos of the goods and the receipt.</p><div class="list">${todo.map(card).join("") || `<div class="empty">Nothing to deliver right now.</div>`}</div></div>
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
      ${sup || o.estTotal > 0 ? `<tfoot><tr><td colspan="${sup ? 4 : 2}" class="r"><b>${sup ? "Your total" : "Estimated total"}</b></td><td class="r num"><b>${RM(sup ? sup.total : o.estTotal)}</b></td></tr></tfoot>` : ""}</table></div>
      ${o.note ? `<p class="small"><b>Note from Dapur Rajawali:</b> ${esc(o.note)}</p>` : ""}
      ${!sup && o.lines.some((l) => !(l.price > 0)) ? `<p class="small muted">Items with “—” have no price yet. When you deliver, key in the total amount for each item — that becomes your price for next time.</p>` : ""}
      ${sup && sup.receipt ? `<button class="btn sm" data-act="viewFile" data-id="${esc(sup.receipt.id)}" data-name="Receipt ${esc(o.no)}" data-type="${esc(sup.receipt.type || "")}">View my receipt</button>` : ""}
      ${payable(o) ? `<div class="card" style="background:var(--sunk);gap:6px"><div class="row between"><h3>Payment</h3>${payChip(o)}</div>${isPaid(o) ? `<p class="small">${RM(o.payment.amount)} paid on ${fmtD(o.payment.date)} by ${esc(o.payment.method || "")}${o.payment.ref ? ` · ref ${esc(o.payment.ref)}` : ""}</p><div><button class="btn sm" data-act="viewFile" data-id="${esc(o.payment.receipt.id)}" data-name="Payment receipt ${esc(o.no)}" data-type="${esc(o.payment.receipt.type || "")}">View payment receipt</button></div>` : `<p class="small muted">Payment terms ${esc(VD().termName(o.terms || (V.prof || {}).terms))}. You'll get an email with the receipt when Dapur Rajawali pays.</p>`}</div>` : ""}
      <div class="row" style="gap:8px;flex-wrap:wrap">
        ${st === "sent" ? `<button class="btn gold" data-act="vAccept">Accept order</button>` : ""}
        ${["sent", "accepted", "issue"].includes(st) ? `<button class="btn ${st === "sent" ? "" : "gold"}" data-act="vDeliver">${st === "issue" ? "Update delivery" : "Deliver"}</button>` : ""}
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

  /* ---- record delivery: qty (same or corrected) + line amount → unit price; photos + receipts ---- */
  const UNITS = ["kg", "g", "pcs", "biji", "ekor", "ikat", "paket", "pek", "botol", "tin", "kotak", "karton", "papan", "beg", "guni", "keping", "tong", "L", "ml"];
  const CONV = { "g>kg": 0.001, "kg>g": 1000, "ml>L": 0.001, "L>ml": 1000 };
  const conv = (q, from, to) => (from === to ? q : CONV[from + ">" + to] != null ? q * CONV[from + ">" + to] : null);
  const draftKey = (poId) => `vend/${ME.app_uid}/draft_${poId}`;
  const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  function draftSt(t) { const e = document.getElementById("vDraftSt"); if (e) e.textContent = t; }
  async function saveDelDraft(manual) { if (!V.del || !V.open) return; const at = nowIso(); const k = draftKey(V.open); const data = { del: V.del, at }; lsSet("dr:" + k, data);
    try { await db.doc(k).set(data); draftSt("Draft saved " + fmtT(at)); if (manual) toast("Draft saved — you can finish later."); } catch (_) { draftSt("Draft saved on this phone"); if (manual) toast("Draft saved on this phone."); } }
  function autosaveDel() { draftSt("Saving…"); clearTimeout(V._ds); V._ds = setTimeout(() => saveDelDraft(false), 1200); }
  async function clearDelDraft(poId) { const k = draftKey(poId); lsSet("dr:" + k, null); try { await db.doc(k).set({ cleared: true, at: nowIso() }); } catch (_) {} }
  act("vDelDraft", () => { clearTimeout(V._ds); saveDelDraft(true); });
  act("vDeliver", async () => { const o = V.orders[V.open]; const prev = o.supply;
    const k = draftKey(o.id); let dr = lsGet("dr:" + k); try { const r = await db.doc(k).get(); const x = r.exists ? r.data() : null; if (x && !x.cleared && (!dr || x.at > dr.at)) dr = x; if (x && x.cleared && dr && x.at >= dr.at) dr = null; } catch (_) {}
    if (dr && dr.del && !prev) { V.del = dr.del; V.del.restored = dr.at; drawModal(); return; }
    const byId = {}; (prev ? prev.lines : []).forEach((l) => (byId[l.id] = l));
    V.del = { transport: prev && prev.transport ? prev.transport : "", lines: o.lines.map((l) => { const p = byId[l.id]; const du = p && p.unit ? p.unit : l.unit; return { id: l.id, name: l.name, unit: l.unit, dunit: du, oq: l.qty, same: p ? r2(p.qty) === r2(l.qty) && du === l.unit : true, qty: p ? p.qty : l.qty, amount: p ? (p.amount != null ? p.amount : r2(p.qty * p.price)) : "" }; }),
      extra: prev ? prev.lines.filter((l) => !o.lines.some((x) => x.id === l.id)).map((l) => ({ id: l.id, name: l.name, unit: l.unit, qty: l.qty, amount: l.amount != null ? l.amount : r2(l.qty * l.price) })) : [],
      note: prev ? prev.note || "" : "", photos: prev ? (prev.photos || []).slice() : [], receipts: prev ? (prev.receipts || (prev.receipt ? [prev.receipt] : [])).slice() : [] };
    drawModal(); });
  const lineQty = (l) => (l.same ? +l.oq : +l.qty || 0);
  const unitPrice = (qty, amount) => { if (!(qty > 0 && +amount > 0)) return 0; const p = +amount / qty; return p < 1 ? Math.round(p * 10000) / 10000 : r2(p); };
  const upTxt = (p) => (p < 1 ? p.toFixed(4) : p.toFixed(2));
  const dUnit = (l) => (l.same ? l.unit : l.dunit || l.unit);
  const delLines = () => V.del.lines.map((l) => { const q = r2(lineQty(l)); return { id: l.id, name: l.name, unit: dUnit(l), orderedUnit: l.unit, qty: q, amount: r2(l.amount), price: unitPrice(q, l.amount) }; }).filter((l) => l.qty > 0)
    .concat(V.del.extra.filter((l) => String(l.name || "").trim() && +l.qty > 0).map((l) => ({ id: l.id, name: String(l.name).trim(), unit: l.unit || "", qty: r2(l.qty), amount: r2(l.amount), price: unitPrice(+l.qty, l.amount) })));
  const delChanged = () => V.del.lines.some((l) => r2(lineQty(l)) !== r2(l.oq) || dUnit(l) !== l.unit) || V.del.extra.some((l) => String(l.name || "").trim() && +l.qty > 0);
  const itemsTotal = () => r2(delLines().reduce((n, l) => n + (+l.amount || 0), 0));
  const delTotal = () => r2(itemsTotal() + (+V.del.transport > 0 ? +V.del.transport : 0));
  function priceHint(id, unit, qty, amount, baseUnit) { const lo0 = lastOwn(id); const up = unitPrice(qty, amount);
    let h = up ? `<div class="small"><b>RM ${upTxt(up)}</b> / ${esc(unit)}</div>` : `<div class="tiny muted">unit price shows here</div>`;
    // compare in the unit being delivered (e.g. last price per kg shown per g when delivering in grams)
    let lo = lo0; if (lo0 && baseUnit && unit !== baseUnit) { const f = conv(1, unit, baseUnit); lo = f != null ? { ...lo0, price: r2(lo0.price * f * 10000) / 10000 } : null; if (!lo) h += `<div class="tiny muted">Last: RM ${(+lo0.price).toFixed(2)} / ${esc(baseUnit)} · ${mmm(lo0.at)}</div>`; }
    if (lo) { const diff = up && Math.abs(up - lo.price) >= 0.005; h += `<div class="tiny ${diff ? "" : "muted"}">Last: RM ${(+lo.price).toFixed(lo.price < 0.1 ? 4 : 2)}${unit !== baseUnit && baseUnit ? " / " + esc(unit) : ""} · ${mmm(lo.at)}</div>`;
      if (diff) h += `<span class="chip ${up > lo.price ? "bad" : "ok"}" style="font-size:.68rem">${up > lo.price ? "▲" : "▼"} ${Math.abs(((up - lo.price) / lo.price) * 100).toFixed(0)}% — price changed</span>`; }
    else if (!lo0) h += `<div class="tiny muted">First time — no last price</div>`;
    return h; }
  const thumbs = (arr, kind) => arr.map((f, i) => `<span class="chip ok" style="display:inline-flex;gap:6px;align-items:center">📷 <a href="#" data-act="viewFile" data-id="${esc(f.id)}" data-name="${esc(f.name || kind)}" data-type="${esc(f.type || "")}">${esc((f.name || kind).slice(0, 24))}</a><a href="#" data-act="vDelFile" data-kind="${kind}" data-i="${i}" aria-label="Remove">✕</a></span>`).join(" ");
  function deliveryForm(o) {
    const d = V.del; const ch = delChanged();
    const rows = d.lines.map((l, i) => { const q = lineQty(l); const diff = r2(q) !== r2(l.oq) || dUnit(l) !== l.unit;
      return `<tr${diff ? ' style="background:var(--bad-soft,#fde8e6)"' : ""}><td><b>${esc(l.name)}</b><div class="small">Ordered <b>${l.oq} ${esc(l.unit)}</b></div></td>
        <td style="min-width:150px"><label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-vd="same" data-i="${i}" ${l.same ? "checked" : ""}> Same as ordered</label>
          ${l.same ? `<div class="small muted">${l.oq} ${esc(l.unit)}</div>` : `<div class="row" style="gap:4px;align-items:center"><input type="number" min="0" step="0.01" data-vd="qty" data-i="${i}" value="${esc(l.qty)}" style="width:90px" aria-label="Quantity delivered"> <select data-vd="dunit" data-i="${i}" aria-label="Unit delivered">${[...new Set([l.unit, ...UNITS])].map((u) => `<option ${u === (l.dunit || l.unit) ? "selected" : ""}>${esc(u)}</option>`).join("")}</select></div><div class="tiny muted">0 if not delivered · change the unit only if you delivered in a different unit (e.g. g)</div>`}</td>
        <td style="width:120px">${q > 0 ? `<input type="number" min="0" step="0.01" data-vd="amount" data-i="${i}" value="${esc(l.amount)}" placeholder="RM total" style="width:100%" aria-label="Total amount">` : `<span class="small muted">—</span>`}</td>
        <td id="vUp${i}" style="min-width:130px">${q > 0 ? priceHint(l.id, dUnit(l), q, l.amount, l.unit) : ""}</td></tr>`; }).join("");
    const ex = d.extra.map((l, i) => `<tr style="background:var(--bad-soft,#fde8e6)"><td><input data-vx="name" data-i="${i}" value="${esc(l.name || "")}" placeholder="Item name (substitute / extra)" style="width:100%"></td>
      <td><div class="row" style="gap:4px"><input type="number" min="0" step="0.01" data-vx="qty" data-i="${i}" value="${esc(l.qty || "")}" placeholder="Qty" style="width:70px"><input data-vx="unit" data-i="${i}" value="${esc(l.unit || "")}" placeholder="kg" style="width:52px"></div></td>
      <td><input type="number" min="0" step="0.01" data-vx="amount" data-i="${i}" value="${esc(l.amount || "")}" placeholder="RM total" style="width:100%"></td>
      <td><span id="vUx${i}" class="small">${unitPrice(+l.qty, l.amount) ? `RM ${unitPrice(+l.qty, l.amount).toFixed(2)} / ${esc(l.unit || "unit")}` : ""}</span> <button class="btn sm ghost" data-act="vDelExtra" data-i="${i}" aria-label="Remove">✕</button></td></tr>`).join("");
    return `<div class="row between"><div><h2>Deliver · ${esc(o.no)}</h2><p class="small muted">Delivery for ${fmtD(o.deliverOn)}. Check each item: tick <b>Same as ordered</b> if it tallies, otherwise enter the quantity you actually sent. Then key in the <b>total amount</b> for that line — the unit price is worked out for you.</p></div><button class="btn ghost" data-act="vDelBack" aria-label="Back">✕</button></div>
      <div class="tw"><table class="t"><thead><tr><th>Item</th><th>Delivered</th><th>Total amount (RM)</th><th>Unit price</th></tr></thead><tbody>${rows}${ex}</tbody>
      <tfoot><tr><td colspan="2" class="r">🚚 Transportation cost (optional)</td><td><input type="number" min="0" step="0.01" data-vt="1" value="${esc(d.transport || "")}" placeholder="RM 0.00" style="width:100%" aria-label="Transportation cost"></td><td class="tiny muted">delivery / lorry charge</td></tr>
      <tr><td colspan="2" class="r"><b>Total</b></td><td><b id="vTot">${RM(delTotal())}</b></td><td></td></tr></tfoot></table></div>
      <div><button class="btn sm ghost" data-act="vAddExtra">+ Item not in the order (substitute / extra)</button></div>
      ${ch ? `<div class="banner bad"><div><b class="t">Different from the order</b><span class="small">Write why below — Dapur Rajawali will see the rows in red.</span></div></div>` : `<div class="banner ok"><div><b class="t">Tallies with the order</b><span class="small">All quantities are the same as ordered.</span></div></div>`}
      <label class="fld full"><span>Note ${ch ? '(why it\'s different) <b class="req">*</b>' : "(optional)"}</span><input data-vn="1" value="${esc(d.note)}" placeholder="e.g. cili padi short 1kg, sent cili merah instead"></label>
      <div class="card" style="background:var(--sunk);gap:8px">
        <div class="fld full"><span>📦 Delivery photos — items delivered <b class="req">*</b></span><input type="file" id="vPhotoFiles" accept="image/*" capture="environment" multiple><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${thumbs(d.photos, "Delivery photo") || '<span class="tiny muted">Add at least one photo of the goods at the kitchen.</span>'}</div></div>
        <div class="fld full"><span>🧾 Receipt / invoice photos <b class="req">*</b></span><input type="file" id="vRcptFiles" accept="image/*,application/pdf" multiple><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${thumbs(d.receipts, "Receipt") || '<span class="tiny muted">Add the receipt or invoice — more than one photo is fine.</span>'}</div></div>
        ${V.uploading ? `<div class="small muted">Uploading ${V.uploading}…</div>` : ""}</div>
      ${d.restored ? `<div class="banner info"><div><b class="t">Draft restored</b><span class="small">Saved ${fmtDT(d.restored)}. Carry on where you left off.</span></div></div>` : ""}
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><button class="btn gold" data-act="vDelSave" ${V.busy || V.uploading ? "disabled" : ""}>✓ Deliver</button><button class="btn" data-act="vDelDraft">💾 Save draft</button><button class="btn ghost" data-act="vDelBack">Back</button><span class="tiny muted" id="vDraftSt">Autosaves as you type</span></div>`;
  }
  function liveUpdate(kind, i) { const t = document.getElementById("vTot"); if (t) t.textContent = RM(delTotal());
    if (kind === "vd") { const l = V.del.lines[i]; const c = document.getElementById("vUp" + i); if (c) c.innerHTML = priceHint(l.id, dUnit(l), lineQty(l), l.amount, l.unit); }
    if (kind === "vx") { const l = V.del.extra[i]; const c = document.getElementById("vUx" + i); if (c) { const up = unitPrice(+l.qty, l.amount); c.textContent = up ? `RM ${up.toFixed(2)} / ${l.unit || "unit"}` : ""; } } }
  document.addEventListener("input", (e) => { const t = e.target; if (!V.del || !t.dataset) return;
    if (t.dataset.vd && t.dataset.vd !== "same") { V.del.lines[+t.dataset.i][t.dataset.vd] = t.value; liveUpdate("vd", +t.dataset.i); }
    else if (t.dataset.vx) { V.del.extra[+t.dataset.i][t.dataset.vx] = t.value; liveUpdate("vx", +t.dataset.i); }
    else if (t.dataset.vn) V.del.note = t.value;
    else if (t.dataset.vt) { V.del.transport = t.value; liveUpdate(); }
    if (t.dataset.vd || t.dataset.vx || t.dataset.vn || t.dataset.vt) autosaveDel(); });
  async function uploadMany(files, kind) { const list = kind === "photo" ? V.del.photos : V.del.receipts; let n = 0;
    for (const f of files) { if (f.size > 20 * 1024 * 1024) { toast(`${f.name} is too big (max 20 MB).`); continue; } V.uploading = `${kind === "photo" ? "photo" : "receipt"} ${++n} of ${files.length}`; drawModal();
      try { const up = await assets.upload(f); list.push({ id: up.id, name: f.name, type: up.contentType, size: up.sizeBytes, at: nowIso() }); } catch (_) { toast(`Couldn't upload ${f.name}.`); } }
    V.uploading = false; drawModal(); autosaveDel(); }
  document.addEventListener("change", async (e) => { const t = e.target; if (!V.del || !t.dataset) return;
    if (t.dataset.vd === "same") { const l = V.del.lines[+t.dataset.i]; l.same = t.checked; if (!t.checked) { l.qty = l.oq; l.dunit = l.unit; } setTimeout(drawModal, 0); autosaveDel(); return; }
    if (t.dataset.vd === "dunit") { V.del.lines[+t.dataset.i].dunit = t.value; setTimeout(drawModal, 0); autosaveDel(); return; }
    if (t.dataset.vd === "qty" || t.dataset.vx) { setTimeout(drawModal, 0); return; }
    if (t.id === "vPhotoFiles" && t.files && t.files.length) return uploadMany([...t.files], "photo");
    if (t.id === "vRcptFiles" && t.files && t.files.length) return uploadMany([...t.files], "receipt"); });
  act("vDelFile", (el) => { (el.dataset.kind === "Receipt" ? V.del.receipts : V.del.photos).splice(+el.dataset.i, 1); drawModal(); });
  act("vAddExtra", () => { V.del.extra.push({ id: "x" + Date.now().toString(36), name: "", qty: "", unit: "", amount: "" }); drawModal(); });
  act("vDelExtra", (el) => { V.del.extra.splice(+el.dataset.i, 1); drawModal(); });
  act("vDelBack", () => { V.del = null; drawModal(); });
  act("vDelSave", async () => { const o = V.orders[V.open]; const d = V.del; const lines = delLines(); const ch = delChanged();
    if (!lines.length) return toast("Nothing delivered? Tick Same as ordered or enter the quantity.");
    const noAmt = lines.find((l) => !(l.amount > 0)); if (noAmt) return toast(`Key in the total amount for ${noAmt.name}.`);
    if (ch && !String(d.note || "").trim()) return toast("Write a short note on why it's different from the order.");
    if (!d.photos.length) return toast("Add at least one delivery photo of the items.");
    if (!d.receipts.length) return toast("Add the receipt / invoice photo.");
    const tr = +d.transport > 0 ? r2(d.transport) : 0;
    const supply = { lines, itemsTotal: itemsTotal(), transport: tr, total: delTotal(), changed: ch, photos: d.photos, receipts: d.receipts, receipt: d.receipts[0], note: String(d.note || "").trim(), at: nowIso() };
    V.busy = true; drawModal();
    try { const again = !!o.supply; await poUpdate(o, { status: "delivered", supply }, again ? "Updated delivery record" : ch ? "Delivered (different from order)" : "Delivered", supply.note);
      // keep the vendor's own price list in step with what was charged
      try { const items = {}; const now = nowIso(); Object.entries(V.prices).forEach(([id, p]) => { if (p.price > 0) items[id] = { price: r2(p.savedPrice || p.price), avail: p.avail !== false, at: p.at || now, prev: p.prev || null }; });
        lines.forEach((l) => { if (!V.items.some((i) => i.id === l.id) || !(l.price > 0)) return; const base = l.orderedUnit || l.unit; const f = conv(1, base, l.unit); if (f == null) return; // price kept per the item's own unit
          const price = r2(l.amount > 0 ? l.amount / (l.qty / f) : l.price * f); const cur = items[l.id]; const changed = cur && Math.abs(cur.price - price) >= 0.005;
          items[l.id] = { price, avail: true, at: now, prev: changed ? { price: cur.price, at: cur.at } : cur ? cur.prev || null : null }; });
        await db.doc(`vend/${ME.app_uid}/prices`).set({ items, updatedAt: now }); Object.entries(items).forEach(([id, x]) => (V.prices[id] = { ...x, savedPrice: x.price })); } catch (_) {}
      clearDelDraft(o.id); notify(o.id, "delivered"); V.del = null; toast("Delivered. Dapur Rajawali has been notified."); }
    catch (e) { toast(vErr(e)); } finally { V.busy = false; drawModal(); vRender(); } });

  /* ---------------- price list ---------------- */
  function lastOwn(id) { let best = null; const p = V.prices[id];
    if (p && p.prev && p.prev.price > 0) best = { price: p.prev.price, at: p.prev.at, src: "price list" };
    if (p && p.savedPrice > 0 && p.at && (!best || p.at > best.at)) best = { price: p.savedPrice, at: p.at, src: "price list" };
    Object.values(V.orders).forEach((o) => (o.supply ? o.supply.lines : []).forEach((l) => { if (l.id === id && l.price > 0 && (!best || o.deliverOn > best.at.slice(0, 10))) best = { price: l.price, at: o.deliverOn, src: "delivered" }; }));
    return best; }
  function pricesView() {
    if (!V.items.length) return `<div class="loader">Loading items…</div>`;
    const q = (S.f.f_vpQ || "").toLowerCase(); const cf = S.f.f_vpC || ""; const groups = {};
    V.items.filter((i) => (!q || i.name.toLowerCase().includes(q)) && (!cf || i.cat === cf)).forEach((i) => (groups[i.cat || "O"] = groups[i.cat || "O"] || []).push(i));
    const set = Object.values(V.prices).filter((p) => p.price > 0).length;
    const mine = ((V.prof || {}).cats || []);
    return `<div class="card"><div class="row between"><div><h3>My prices</h3><p class="small muted">Your price per unit for each item you supply. Dapur Rajawali sees these when ordering. ${set} item${set === 1 ? "" : "s"} priced. The small grey line shows your last price and when.</p></div><button class="btn gold" data-act="vPriceSave" ${V.busy ? "disabled" : ""}>Save prices</button></div>
      <div class="form">${inp("f_vpQ", "Search", "", { ph: "e.g. bawang" })}${sel("f_vpC", "Group", [["", "All groups"], ...Object.entries(CATN).filter(([k]) => !"FD".includes(k) && V.items.some((i) => i.cat === k))], "", { attrs: "data-rerender" })}</div>
      ${Object.entries(groups).sort((a, b) => (mine.includes(b[0]) ? 1 : 0) - (mine.includes(a[0]) ? 1 : 0)).map(([c, arr]) => `<h3 style="margin-top:6px">${esc(CATN[c] || c)}</h3><div class="tw"><table class="t"><thead><tr><th>Item</th><th>Unit</th><th>My price (RM / unit)</th><th>I supply this</th></tr></thead><tbody>
        ${arr.sort((a, b) => a.name.localeCompare(b.name)).map((i) => { const p = V.prices[i.id] || {}; const lo = lastOwn(i.id); return `<tr><td>${esc(i.name)}${i.note ? `<div class="tiny muted">${esc(i.note)}</div>` : ""}</td><td>${esc(i.unit)}</td>
          <td style="width:140px"><input type="number" min="0" step="0.01" data-vp="${esc(i.id)}" value="${p.price > 0 ? esc(p.price) : ""}" placeholder="—" style="width:100%">${lo ? `<div class="tiny muted">Last: RM ${(+lo.price).toFixed(2)} · ${mmm(lo.at)}</div>` : ""}</td><td><input type="checkbox" data-va="${esc(i.id)}" ${p.avail !== false && p.price > 0 ? "checked" : ""}></td></tr>`; }).join("")}</tbody></table></div>`).join("")}
      <div><button class="btn gold" data-act="vPriceSave" ${V.busy ? "disabled" : ""}>Save prices</button></div></div>`;
  }
  document.addEventListener("input", (e) => { const t = e.target; if (t.dataset && t.dataset.vp) { const p = (V.prices[t.dataset.vp] = V.prices[t.dataset.vp] || {}); p.price = t.value === "" ? 0 : +t.value; p._d = 1; }
    if (t.id === "f_vpQ") { clearTimeout(V._q); V._q = setTimeout(vRender, 300); } });
  document.addEventListener("change", (e) => { const t = e.target; if (t.dataset && t.dataset.va) { const p = (V.prices[t.dataset.va] = V.prices[t.dataset.va] || {}); p.avail = t.checked; p._d = 1; } });
  act("vPriceSave", async () => { const items = {}; let n = 0; const now = nowIso();
    for (const [id, p] of Object.entries(V.prices)) { if (!(+p.price > 0)) continue; const changed = p.savedPrice > 0 && r2(p.savedPrice) !== r2(p.price);
      items[id] = { price: r2(p.price), avail: p.avail !== false, at: changed || !(p.savedPrice > 0) ? now : p.at || now, prev: changed ? { price: r2(p.savedPrice), at: p.at || now } : p.prev || null }; n++; }
    V.busy = true; vRender();
    try { await db.doc(`vend/${ME.app_uid}/prices`).set({ items, updatedAt: now }); Object.entries(items).forEach(([id, x]) => (V.prices[id] = { ...x, savedPrice: x.price })); log("Updated price list", { detail: `${n} items priced` }); toast("Prices saved"); } catch (e) { toast(vErr(e)); } finally { V.busy = false; vRender(); } });

  /* ---------------- payments ---------------- */
  function paymentsView() {
    if (!V.ready) return `<div class="loader">Loading…</div>`;
    const all = Object.values(V.orders).filter(payable); const unpaid = all.filter((o) => !isPaid(o)).sort((a, b) => dueOf(a).localeCompare(dueOf(b))); const paid = all.filter(isPaid).sort((a, b) => (b.payment.date || "").localeCompare(a.payment.date || ""));
    const sum = (l) => l.reduce((n, o) => n + (o.supply ? o.supply.total : 0), 0);
    const row = (o) => `<tr><td><a href="#" data-act="vOpen" data-id="${esc(o.id)}" style="white-space:nowrap"><b>${esc(o.no)}</b></a><div class="tiny muted">Delivered ${fmtD(o.deliverOn)}</div><div style="margin-top:4px">${payChip(o)}</div></td><td class="r"><div class="num" style="white-space:nowrap"><b>${RM(isPaid(o) ? o.payment.amount : o.supply ? o.supply.total : o.estTotal)}</b></div>${isPaid(o) ? `<button class="btn sm" style="margin-top:4px" data-act="viewFile" data-id="${esc(o.payment.receipt.id)}" data-name="Payment receipt ${esc(o.no)}" data-type="${esc(o.payment.receipt.type || "")}">🧾 Receipt</button>` : ""}</td></tr>`;
    return `<div class="card"><h3>Payments</h3><p class="small muted">Your payment terms: <b>${esc(VD().termName((V.prof || {}).terms))}</b>. When Dapur Rajawali pays, the receipt appears here and is emailed to you.</p>
      <div class="grid3"><div class="stat"><span class="v num">${RM(sum(unpaid))}</span><span class="l">Waiting for payment (${unpaid.length})</span></div><div class="stat"><span class="v num">${unpaid.filter((o) => dueOf(o) < todayStr()).length}</span><span class="l">Overdue</span></div><div class="stat"><span class="v num">${RM(paid.reduce((n, o) => n + o.payment.amount, 0))}</span><span class="l">Paid to you</span></div></div>
      <h3>Not paid yet</h3><div class="tw"><table class="t"><tbody>${unpaid.map(row).join("") || `<tr><td class="muted">Nothing outstanding.</td></tr>`}</tbody></table></div>
      <h3>Paid</h3><div class="tw"><table class="t"><tbody>${paid.map(row).join("") || `<tr><td class="muted">No payments yet.</td></tr>`}</tbody></table></div></div>`;
  }

  /* ---------------- profile ---------------- */
  function profileView() {
    const p = V.prof || ME.vendor || {}; const t = p.type === "company" ? "sdnbhd" : p.type; const co = t !== "freelance"; const exp = p.ssmExpiry, expd = exp && exp < todayStr();
    const cats = S.f.vCats || p.cats || [];
    return `<div class="card"><h3>Business profile</h3><p class="small muted">${esc(VD().VTYPE[t] || "")} · approved by Dapur Rajawali. Business name, SSM / MyKad number and payment terms can only be changed by the owner.</p>
      ${expd ? `<div class="banner bad"><div><b class="t">Your SSM registration expired on ${fmtD(exp)}</b><span class="small">Renew it, then update the expiry date and upload the new certificate below.</span></div></div>` : ""}
      <div class="form"><label class="fld"><span>${co ? "Business name" : "Name"}</span><input value="${esc(p.bizName || p.name || "")}" disabled></label>
      <label class="fld"><span>${co ? "SSM registration no." : "MyKad no."}</span><input value="${esc(co ? p.ssm || "" : p.ic || "")}" disabled></label>
      <label class="fld"><span>Payment terms</span><input value="${esc(VD().termName(p.terms))}" disabled></label>
      ${t === "enterprise" ? inp("f_vExp", "SSM expiry date", p.ssmExpiry || "", { type: "date" }) : ""}
      ${inp("f_vPhone", "Phone", p.phone || ME.phone || "")}${inp("f_vEmail", "Contact email (orders & payments)", p.email || ME.email || "", { type: "email" })}${inp("f_vAddr", "Business address", p.address || "", { full: 1 })}${(() => { const banks = VD().MY_BANKS || []; const cur = S.f.f_vBankSel !== undefined ? S.f.f_vBankSel : banks.includes(p.bank) ? p.bank : p.bank ? "__other" : ""; return `<label class="fld"><span>Bank</span><select id="f_vBankSel" data-rerender><option value="">Choose bank…</option>${banks.map((b) => `<option ${b === cur ? "selected" : ""}>${esc(b)}</option>`).join("")}<option value="__other" ${cur === "__other" ? "selected" : ""}>Other (type the name)</option></select>${cur === "__other" ? `<input id="f_vBank" value="${esc(S.f.f_vBank !== undefined ? S.f.f_vBank : banks.includes(p.bank) ? "" : p.bank || "")}" placeholder="Bank name" style="margin-top:6px">` : ""}</label>`; })()}${inp("f_vAcc", "Account no.", p.account || "")}
      <div class="fld full"><span>What you supply</span><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${VD().SUPPLY_CATS.map(([k, l]) => `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;padding:6px 10px"><input type="checkbox" data-vcat="${k}" ${cats.includes(k) ? "checked" : ""} style="margin:0">${esc(l)}</label>`).join("")}</div>
        ${cats.includes("O") ? `<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">${otherList().map((v, i) => `<div class="row" style="gap:6px"><input data-voth="${i}" value="${esc(v)}" placeholder="e.g. Kuih-muih" style="flex:1"><button type="button" class="btn sm ghost" data-act="vOthDel" data-i="${i}" aria-label="Remove">✕</button></div>`).join("")}<div><button type="button" class="btn sm" data-act="vOthAdd">+ Add another</button></div></div>` : ""}</div>
      <div class="fld full"><span>Bank QR / statement header</span><div class="row" style="gap:8px;align-items:center">${p.bankDoc ? `<a href="#" data-open-file="${esc(p.bankDoc.id)}">View current</a>` : '<span class="chip warn">Not uploaded</span>'}<input type="file" id="vQrFile" accept="image/*,application/pdf"></div></div></div>
      <div class="row"><button class="btn gold" data-act="vProfSave" ${V.busy ? "disabled" : ""}>Save</button></div></div>
      ${co ? `<div class="card"><h3>SSM certificate</h3><p class="small muted">Upload your SSM registration certificate (e-Info / Form D / Form 9). Photo or PDF.</p>${p.ssmCert ? `<div class="row" style="gap:8px"><span class="chip ok">Uploaded ${fmtD(p.ssmCert.at)}</span><button class="btn sm" data-act="viewFile" data-id="${esc(p.ssmCert.id)}" data-name="SSM certificate" data-type="${esc(p.ssmCert.type || "")}">View</button></div>` : `<span class="chip warn">Not uploaded yet</span>`}
        <label class="fld full"><span>${p.ssmCert ? "Replace" : "Upload"} certificate</span><input type="file" id="vSsmFile" accept="image/*,application/pdf"></label></div>` : ""}`;
  }
  const otherList = () => { if (!S.f.vOther) S.f.vOther = ((V.prof || {}).otherCats || []).slice(); if (!S.f.vOther.length) S.f.vOther.push(""); return S.f.vOther; };
  act("vOthAdd", () => { otherList().push(""); vRender(); });
  act("vOthDel", (el) => { otherList().splice(+el.dataset.i, 1); vRender(); });
  document.addEventListener("input", (e) => { const t = e.target; if (t.dataset && t.dataset.voth !== undefined) otherList()[+t.dataset.voth] = t.value; });
  document.addEventListener("change", (e) => { const t = e.target; if (t.dataset && t.dataset.vcat) { setTimeout(vRender, 0); const cur = new Set(S.f.vCats || (V.prof || {}).cats || []); t.checked ? cur.add(t.dataset.vcat) : cur.delete(t.dataset.vcat); S.f.vCats = [...cur]; } });
  act("vProfSave", async () => { const P = V.prof || {}; const g = (k, d) => String(S.f[k] ?? d ?? "").trim();
    const cats = S.f.vCats || P.cats || []; const oth = cats.includes("O") ? otherList().map((x) => x.trim()).filter(Boolean) : [];
    const bsel = S.f.f_vBankSel !== undefined ? S.f.f_vBankSel : null; const bank = bsel === null ? P.bank || "" : bsel === "__other" ? g("f_vBank", "") : bsel;
    if (cats.includes("O") && !oth.length) return toast("Type what else you supply under Lain-lain (other).");
    const patch = { phone: g("f_vPhone", P.phone), email: g("f_vEmail", P.email).toLowerCase(), address: g("f_vAddr", P.address), bank, account: g("f_vAcc", P.account), cats, otherCats: oth, supplies: cats.filter((c) => c !== "O").map(VD().catName).concat(oth).join(", ") };
    if (P.type === "enterprise") patch.ssmExpiry = g("f_vExp", P.ssmExpiry);
    if (!cats.length) return toast("Choose at least one thing you supply."); if (!patch.address) return toast("Enter your business address."); if (patch.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email)) return toast("Check the contact email.");
    V.busy = true; vRender();
    try { await db.doc("vend/" + ME.app_uid).update(patch); Object.assign(V.prof, patch); delete S.f.vCats; delete S.f.vOther; delete S.f.f_vBankSel; log("Updated business profile"); toast("Saved"); } catch (e) { toast(vErr(e)); } finally { V.busy = false; vRender(); } });
  document.addEventListener("change", async (e) => { const t = e.target; if (!["vSsmFile", "vQrFile"].includes(t.id) || !t.files || !t.files[0]) return; const f = t.files[0]; if (f.size > 10 * 1024 * 1024) return toast("File is too big (max 10 MB).");
    const isQr = t.id === "vQrFile";
    try { const up = await assets.upload(f); const doc = { id: up.id, name: f.name, type: up.contentType, at: nowIso() }; await db.doc("vend/" + ME.app_uid).update(isQr ? { bankDoc: doc } : { ssmCert: doc }); V.prof[isQr ? "bankDoc" : "ssmCert"] = doc; log(isQr ? "Uploaded bank QR / header" : "Uploaded SSM certificate"); toast(isQr ? "Bank QR uploaded" : "SSM certificate uploaded"); } catch (_) { toast("Couldn't upload. Try a smaller file or a photo."); } vRender(); });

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
    db.doc("cat/items").onSnapshot((s) => { const d = s.exists ? s.data() : {}; V.items = (d.items || []).map((r) => (Array.isArray(r) ? { id: r[0], name: r[1], unit: r[2], note: r[5], cat: r[6] || "O" } : r)); softRender(); }, (e) => console.error(e));
    db.doc(`vend/${ME.app_uid}/prices`).onSnapshot((s) => { if (Object.values(V.prices).some((p) => p._d)) return; const it = (s.exists && s.data().items) || {}; V.prices = JSON.parse(JSON.stringify(it)); Object.values(V.prices).forEach((p) => (p.savedPrice = p.price)); softRender(); }, (e) => console.error(e));
    db.doc(`vend/${ME.app_uid}`).onSnapshot((s) => { V.prof = s.exists ? s.data() : Object.assign({}, ME.vendor || {}, { name: ME.name }); softRender(); }, (e) => console.error(e));
    setInterval(() => { if (!document.hidden) db.collection("po").get().then((q) => { const o = {}; q.docs.forEach((d) => (o[d.id] = { id: d.id, ...d.data() })); V.orders = o; softRender(); }).catch(() => {}); }, 60000);
    vRender();
  };
})();

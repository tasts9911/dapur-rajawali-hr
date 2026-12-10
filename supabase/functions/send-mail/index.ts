// Dapur Rajawali HR — sends every email from the business Gmail account.
// Secrets (set in Supabase → Edge Functions → Secrets):
//   GMAIL_USER          dapur.rajawali26@gmail.com
//   GMAIL_APP_PASSWORD  16-character Google app password for that account
//   SITE_URL            https://dapur-rajawali-hr.vercel.app
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.14";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

// ---------- Purchase order (PDF + HTML) ----------
const BIZ = { legal: "TASTS GROUP ENTERPRISE", trade: "Dapur Rajawali", reg: "202603263501 (AS0522733-H)", addr: "KM26, Medan Selera D'Muara, Jalan Fikri, Kg Hujong Tanjung, Seberang Takir, 21300 Kuala Terengganu, Terengganu", phone: "018-389 9115" };
const latin = (s: unknown) => String(s ?? "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/·/g, "-").replace(/[^\x20-\x7E -ÿ]/g, "");
const money = (n: number) => (Math.round((+n || 0) * 100) / 100).toFixed(2);
const escH = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
function dmy(d: string) { return d ? new Date(d.length <= 10 ? d + "T00:00" : d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-"; }
function termName(t: string) { return !t || t === "COD" ? "COD (cash on delivery)" : `${t} days`; }

async function poPdf(po: any, v: any, biz: any): Promise<Uint8Array> {
  const doc = await PDFDocument.create(); const f = await doc.embedFont(StandardFonts.Helvetica); const fb = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595.28, 841.89]); const W = 595.28, M = 40; let y = 800;
  const gold = rgb(0.6, 0.43, 0.05), ink = rgb(0.1, 0.09, 0.07), mute = rgb(0.42, 0.4, 0.35), line = rgb(0.85, 0.84, 0.8);
  const t = (s: unknown, x: number, yy: number, o: { b?: boolean; s?: number; c?: any; r?: boolean } = {}) => { const font = o.b ? fb : f; const size = o.s || 9.5; const txt = latin(s); const w = font.widthOfTextAtSize(txt, size); page.drawText(txt, { x: o.r ? x - w : x, y: yy, size, font, color: o.c || ink }); };
  const wrap = (s: unknown, width: number, size = 9.5, font = f) => { const out: string[] = []; let cur = ""; for (const w of latin(s).split(/\s+/)) { const n = cur ? cur + " " + w : w; if (font.widthOfTextAtSize(n, size) > width && cur) { out.push(cur); cur = w; } else cur = n; } if (cur) out.push(cur); return out.length ? out : [""]; };
  // header
  page.drawRectangle({ x: 0, y: 770, width: W, height: 72, color: rgb(0.06, 0.055, 0.045) });
  t(biz.trade || BIZ.trade, M, 812, { b: true, s: 18, c: rgb(0.89, 0.71, 0.29) }); t(`${biz.legal || BIZ.legal}  -  SSM ${biz.reg || BIZ.reg}`, M, 795, { s: 8.5, c: rgb(0.95, 0.89, 0.72) });
  t("PURCHASE ORDER", W - M, 810, { b: true, s: 16, c: rgb(0.95, 0.89, 0.72), r: true }); t(po.no, W - M, 793, { b: true, s: 11, c: rgb(0.89, 0.71, 0.29), r: true });
  y = 748;
  // from / to boxes
  const box = (x: number, title: string, rows: string[]) => { let yy = y; t(title, x, yy, { b: true, s: 8, c: gold }); yy -= 13; for (const r of rows) for (const l of wrap(r, 240)) { t(l, x, yy); yy -= 12; } return yy; };
  const y1 = box(M, "BUYER", [biz.legal || BIZ.legal, `(${biz.trade || BIZ.trade})`, biz.addr || BIZ.addr, `Tel ${biz.phone || BIZ.phone}`]);
  const vrows = [v.bizName || po.vendorName || "", v.type === "freelance" ? (v.ic ? "MyKad " + v.ic : "") : (v.ssm ? "SSM " + v.ssm : ""), v.address || "", [v.phone ? "Tel " + v.phone : "", v.email || ""].filter(Boolean).join("  -  ")].filter(Boolean);
  const y2 = box(305, "SUPPLIER", vrows);
  y = Math.min(y1, y2) - 8;
  // meta row
  page.drawRectangle({ x: M, y: y - 34, width: W - 2 * M, height: 40, color: rgb(0.95, 0.94, 0.92) });
  const meta: [string, string][] = [["PO date", dmy((po.approval && po.approval.at) || po.createdAt)], ["Deliver on", dmy(po.deliverOn)], ["Payment terms", termName(po.terms)], ["Ordered by", po.byName || "-"]];
  meta.forEach(([k, val], i) => { const x = M + 8 + i * 129; t(k.toUpperCase(), x, y - 8, { b: true, s: 7, c: mute }); t(val, x, y - 22, { b: true, s: 9 }); });
  y -= 52;
  // table
  const cols = [M, M + 24, 330, 390, 445, W - M];
  const head = () => { page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.1, 0.09, 0.07) }); const hc = rgb(0.95, 0.89, 0.72);
    t("#", cols[0] + 6, y, { b: true, s: 8, c: hc }); t("ITEM", cols[1], y, { b: true, s: 8, c: hc }); t("QTY", cols[3] - 6, y, { b: true, s: 8, c: hc, r: true }); t("UNIT", cols[3] + 4, y, { b: true, s: 8, c: hc }); t("UNIT PRICE", cols[4] + 45, y, { b: true, s: 8, c: hc, r: true }); t("AMOUNT", cols[5] - 6, y, { b: true, s: 8, c: hc, r: true }); y -= 22; };
  head();
  (po.lines || []).forEach((l: any, i: number) => {
    const nm = wrap(l.name, 290 - 24); const h = Math.max(1, nm.length) * 12 + 6;
    if (y - h < 120) { page = doc.addPage([595.28, 841.89]); y = 800; head(); }
    nm.forEach((s, k) => t(s, cols[1], y - k * 12)); t(String(i + 1), cols[0] + 6, y, { c: mute });
    t(String(l.qty), cols[3] - 6, y, { r: true, b: true }); t(l.unit || "", cols[3] + 4, y);
    t(l.price > 0 ? money(l.price) : "-", cols[4] + 45, y, { r: true }); t(l.price > 0 ? money(l.qty * l.price) : "-", cols[5] - 6, y, { r: true });
    y -= h; page.drawLine({ start: { x: M, y: y + 8 }, end: { x: W - M, y: y + 8 }, thickness: 0.5, color: line });
  });
  y -= 6;
  const priced = (po.lines || []).every((l: any) => l.price > 0);
  t(priced ? "TOTAL (RM)" : "ESTIMATED TOTAL (RM)", cols[4] + 45, y, { b: true, s: 9, r: true }); t(po.estTotal > 0 ? money(po.estTotal) : "-", cols[5] - 6, y, { b: true, s: 11, r: true });
  y -= 22;
  if (!priced) { for (const l of wrap("Items marked '-' have no agreed price yet. Please key in the actual amount for each item when you record the delivery; it becomes your price for future orders.", W - 2 * M, 8.5)) { t(l, M, y, { s: 8.5, c: mute }); y -= 11; } y -= 4; }
  if (po.note) { t("NOTE", M, y, { b: true, s: 8, c: gold }); y -= 12; for (const l of wrap(po.note, W - 2 * M)) { t(l, M, y); y -= 12; } y -= 4; }
  t("INSTRUCTIONS", M, y, { b: true, s: 8, c: gold }); y -= 12;
  for (const s of ["1. Accept this order in the supplier portal.", "2. Deliver on the date above. If any item or quantity differs, record the actual quantity and amount.", "3. Upload photos of the goods and the receipt/invoice when you press Deliver.", "4. Payment follows the payment terms above, after Dapur Rajawali confirms the delivery."]) { for (const l of wrap(s, W - 2 * M)) { t(l, M, y); y -= 12; } }
  // footer
  const pages = doc.getPages(); pages.forEach((p, i) => { p.drawLine({ start: { x: M, y: 50 }, end: { x: W - M, y: 50 }, thickness: 0.5, color: line });
    const ft = latin(`${po.no}  -  computer-generated purchase order, no signature required  -  page ${i + 1} of ${pages.length}`); p.drawText(ft, { x: M, y: 38, size: 7.5, font: f, color: mute }); });
  return await doc.save();
}
function poHtml(po: any, v: any, biz: any, site: string) {
  const priced = (po.lines || []).every((l: any) => l.price > 0);
  const rows = (po.lines || []).map((l: any, i: number) => `<tr><td style="padding:8px;border-bottom:1px solid #e5e2da;color:#6a6558">${i + 1}</td><td style="padding:8px;border-bottom:1px solid #e5e2da">${escH(l.name)}</td><td style="padding:8px;border-bottom:1px solid #e5e2da;text-align:right;white-space:nowrap"><b>${escH(l.qty)}</b> ${escH(l.unit || "")}</td><td style="padding:8px;border-bottom:1px solid #e5e2da;text-align:right">${l.price > 0 ? money(l.price) : "—"}</td><td style="padding:8px;border-bottom:1px solid #e5e2da;text-align:right">${l.price > 0 ? money(l.qty * l.price) : "—"}</td></tr>`).join("");
  const cell = (k: string, val: string) => `<td style="padding:8px 10px;vertical-align:top"><div style="font-size:11px;color:#6a6558;text-transform:uppercase;letter-spacing:.05em">${k}</div><div style="font-weight:700">${escH(val)}</div></td>`;
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1813;max-width:640px;margin:0 auto">
  <div style="background:#0f0e0b;color:#f2e3b8;padding:16px 18px;border-radius:10px 10px 0 0"><div style="font-size:20px;font-weight:800;color:#e2b649">${escH(biz.trade || BIZ.trade)}</div><div style="font-size:12px">${escH(biz.legal || BIZ.legal)} · SSM ${escH(biz.reg || BIZ.reg)}</div><div style="margin-top:8px;font-size:16px;font-weight:800">PURCHASE ORDER ${escH(po.no)}</div></div>
  <div style="border:1px solid #dad6cc;border-top:0;border-radius:0 0 10px 10px;padding:14px 16px">
  <p style="margin:0 0 10px">Assalamualaikum <b>${escH(v.bizName || po.vendorName)}</b>,<br>Pesanan baru daripada Dapur Rajawali. Sila hantar pada <b>${escH(dmy(po.deliverOn))}</b>.<br>New order from Dapur Rajawali — please deliver on <b>${escH(dmy(po.deliverOn))}</b>. The PO is attached as a PDF.</p>
  <table style="width:100%;border-collapse:collapse;background:#f3f2ee;border-radius:8px;font-size:13px"><tr>${cell("PO date", dmy((po.approval && po.approval.at) || po.createdAt))}${cell("Deliver on", dmy(po.deliverOn))}${cell("Payment terms", termName(po.terms))}${cell("Ordered by", po.byName || "-")}</tr></table>
  <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:13px"><thead><tr style="background:#1a1813;color:#f2e3b8"><th style="padding:8px;text-align:left">#</th><th style="padding:8px;text-align:left">Item</th><th style="padding:8px;text-align:right">Qty</th><th style="padding:8px;text-align:right">Unit price</th><th style="padding:8px;text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody>
  <tfoot><tr><td colspan="4" style="padding:8px;text-align:right;font-weight:700">${priced ? "Total (RM)" : "Estimated total (RM)"}</td><td style="padding:8px;text-align:right;font-weight:800">${po.estTotal > 0 ? money(po.estTotal) : "—"}</td></tr></tfoot></table>
  ${priced ? "" : `<p style="font-size:12px;color:#6a6558">Barang bertanda “—” belum ada harga: masukkan jumlah RM semasa hantar. / Items marked “—” have no price yet: key in the RM amount when you deliver — it becomes your price for next time.</p>`}
  ${po.note ? `<p style="background:#f4e7c6;padding:8px 10px;border-radius:8px;font-size:13px"><b>Note:</b> ${escH(po.note)}</p>` : ""}
  <p style="font-size:13px;margin:12px 0 4px"><b>Langkah / Steps</b></p><ol style="font-size:13px;margin:0;padding-left:18px"><li>Tekan <b>Accept order</b> / Press <b>Accept order</b>.</li><li>Selepas hantar, tekan <b>Deliver</b>: sahkan kuantiti (atau betulkan), masukkan jumlah RM, muat naik gambar barang dan resit. / After delivering, press <b>Deliver</b>: confirm quantities (or correct them), key in the amount, upload photos of the goods and the receipt.</li></ol>
  <p style="margin:14px 0"><a href="${escH(site)}" style="background:#9a6e0e;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:700">Open supplier portal</a></p>
  <p style="font-size:11px;color:#6a6558;margin:0">${escH(biz.legal || BIZ.legal)} · ${escH(biz.addr || BIZ.addr)} · Tel ${escH(biz.phone || BIZ.phone)}</p></div></div>`;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const list = (x: unknown): string[] =>
  (Array.isArray(x) ? x : x ? [x] : []).map((s) => String(s).trim()).filter((s) => EMAIL.test(s));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const FROM = (Deno.env.get("GMAIL_USER") || "").trim().toLowerCase();
    const PASS = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
    const SITE = Deno.env.get("SITE_URL") || "";
    // Hard rule: never send from the NinjaVan work address.
    if (!FROM || !PASS || /ninjavan/i.test(FROM)) return json({ error: "Email sender is not set up." }, 500);

    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") || "";
    const sb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "Not signed in" }, 401);
    const svc = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: me } = await svc.from("members").select("*").eq("id", user.id).maybeSingle();
    if (!me) return json({ error: "No account" }, 403);

    const body = await req.json();
    const tx = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: FROM, pass: PASS } });
    const from = `"Dapur Rajawali" <${FROM}>`;

    // 1) New registration → tell the admins (any signed-in pending user, once)
    if (body.kind === "registration") {
      if (me.status !== "pending" || me.notified_at) return json({ ok: true, skipped: true });
      const { data: admins } = await svc.from("members").select("email").eq("status", "approved").in("role", ["admin", "super"]);
      const to = list((admins || []).map((a: { email: string }) => a.email));
      if (!to.length) return json({ ok: true, skipped: true });
      const roleName = ({ staff: "Staff", head: "Department Head", admin: "Admin", vendor: "Vendor / Supplier" } as Record<string, string>)[me.requested_role] || me.requested_role;
      await tx.sendMail({
        from, to,
        subject: `New registration: ${me.name || me.email} (${roleName})`,
        text: `${me.name || ""} <${me.email}> registered on Dapur Rajawali HR as ${roleName}.\nPhone: ${me.phone || "-"}\nNote: ${me.note || "-"}${me.vendor ? `\nBusiness: ${me.vendor.bizName || "-"} · ${me.vendor.type === "freelance" ? "Freelance" : (me.vendor.type === "enterprise" ? "Enterprise" : "Sdn Bhd") + " · SSM " + (me.vendor.ssm || "-") + (me.vendor.ssmExpiry ? " (expires " + me.vendor.ssmExpiry + ")" : "")}\nSupplies: ${me.vendor.supplies || "-"}\nPayment terms: ${me.vendor.terms === "COD" ? "COD" : (me.vendor.terms || "-") + " days"}` : ""}\n\nApprove or reject: ${SITE}${me.requested_role === "vendor" ? " (Vendors tab)" : "/?users=1"}`,
      });
      await svc.from("members").update({ notified_at: new Date().toISOString() }).eq("id", me.id);
      return json({ ok: true });
    }

    // Grocery orders: the orderer (Head of Chef / admin) and the order's vendor notify each other
    if (body.kind === "po_event") {
      if (me.status !== "approved") return json({ error: "Not approved" }, 403);
      const { data: row } = await svc.from("docs").select("data").eq("path", "po/" + String(body.id || "")).maybeSingle();
      if (!row) return json({ error: "Order not found" }, 404);
      const po = row.data as Record<string, any>;
      const isVendor = me.role === "vendor" && me.app_uid === po.vendor;
      const { data: gl } = await sb.rpc("gro_level"); // same rule as the database (includes the Head of Chef default)
      const lvl = me.role === "vendor" ? 0 : Number(gl) || 0;
      const isOrderer = lvl >= 2;
      if (!isVendor && !isOrderer) return json({ error: "Not allowed" }, 403);
      const fmt = (d: string) => new Date(d + "T00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
      const rm = (n: number) => "RM " + (Math.round((+n || 0) * 100) / 100).toFixed(2);
      const lines = (po.lines || []).map((l: any) => `- ${l.name}: ${l.qty} ${l.unit || ""}${l.price ? " @ " + rm(l.price) : ""}${l.stockNow != null && !isVendor && body.event === "review" ? " (in stock now: " + l.stockNow + ")" : ""}`).join("\n");
      const ev = String(body.event || "");
      let to: string[] = [], subject = "", text = "";
      if (isVendor && ["accepted", "delivered"].includes(ev)) {
        const { data: by } = await svc.from("members").select("email").eq("app_uid", po.by).maybeSingle();
        to = list([by && by.email, FROM].filter(Boolean));
        const sup = po.supply || {};
        const sl = (sup.lines || []).map((l: any) => `- ${l.name}: ${l.qty} ${l.unit || ""} = ${rm(l.amount != null ? l.amount : l.qty * l.price)}`).join("\n");
        subject = ev === "accepted" ? `${po.no} accepted by ${po.vendorName}` : `${po.no} delivered by ${po.vendorName}${sup.changed ? " — items/prices changed" : ""}`;
        text = ev === "accepted"
          ? `${po.vendorName} accepted order ${po.no} for delivery on ${fmt(po.deliverOn)}.\n\n${SITE}`
          : `${po.vendorName} recorded the delivery for ${po.no} (${fmt(po.deliverOn)}).\n${sup.changed ? "\nWhat was supplied is DIFFERENT from the order. Please check the receipt.\n" : ""}\nSupplied:\n${sl}${sup.transport > 0 ? "\nTransportation: " + rm(sup.transport) : ""}\nTotal: ${rm(sup.total)}${po.estTotal > 0 ? " (ordered estimate " + rm(po.estTotal) + ")" : ""}${sup.note ? "\nVendor note: " + sup.note : ""}\n\nCheck and confirm: ${SITE}`;
      } else if (isOrderer && ev === "review") {
        const { data: mgrs } = await svc.from("members").select("email").eq("status", "approved").or("role.eq.super,gro_access.eq.manage");
        to = list((mgrs || []).map((m: { email: string }) => m.email));
        subject = `Perlu kelulusan / Approval needed: ${po.no} — deliver ${fmt(po.deliverOn)}`;
        text = `${po.byName || "Head of Chef"} submitted grocery order ${po.no} for delivery on ${fmt(po.deliverOn)}. Choose the vendor and approve it in the app.\n\n${lines}${po.estTotal > 0 ? "\nEstimated total: " + rm(po.estTotal) : ""}${po.note ? "\nNote: " + po.note : ""}\n\nReview and approve (it is sent to the vendor only after approval): ${SITE}`;
      } else if (lvl >= 3 && ["approved", "rejected"].includes(ev)) {
        const { data: by } = await svc.from("members").select("email").eq("app_uid", po.by).maybeSingle();
        to = list([by && by.email]);
        const ap = po.approval || {};
        const qlines = (po.lines || []).map((l: any) => `- ${l.name}: ${l.qty} ${l.unit || ""}`).join("\n");
        subject = ev === "approved" ? `Diluluskan / Approved: ${po.no} — sent to ${po.vendorName}` : `Tidak diluluskan / Returned: ${po.no}`;
        text = ev === "approved"
          ? `Your grocery order ${po.no} was approved by ${ap.byName || "the owner"} and sent to ${po.vendorName} for delivery on ${fmt(po.deliverOn)}.\n\n${qlines}${ap.note ? "\nNote: " + ap.note : ""}\n\n${SITE}`
          : `Your grocery order ${po.no} was returned by ${ap.byName || "the owner"}.\nReason: ${ap.note || "-"}\n\nYou can change it and send it again: ${SITE}`;
      } else if (isOrderer && ["new", "cancelled", "issue", "received", "paid"].includes(ev)) {
        if (["new", "paid"].includes(ev) && lvl < 3) return json({ error: "Only the owner can send orders to vendors or record payments" }, 403);
        if (!po.approval || ["review", "rejected"].includes(po.status)) return json({ ok: true, skipped: true }); // vendor never saw it
        const { data: v } = await svc.from("members").select("email").eq("app_uid", po.vendor).maybeSingle();
        const { data: vp } = await svc.from("docs").select("data").eq("path", "vend/" + po.vendor).maybeSingle();
        to = list([(vp && vp.data && vp.data.email) || (v && v.email)]);
        if (ev === "paid") {
          const pay = po.payment || {};
          subject = `Bayaran diterima / Payment made: ${po.no} — ${rm(pay.amount)}`;
          text = `Assalamualaikum ${po.vendorName},\n\nDapur Rajawali telah membuat bayaran untuk pesanan ${po.no}.\nDapur Rajawali has paid for order ${po.no} (delivered ${fmt(po.deliverOn)}).\n\nAmount: ${rm(pay.amount)}\nDate: ${fmt(pay.date)}\nMethod: ${pay.method || "-"}${pay.ref ? "\nReference: " + pay.ref : ""}\n\nThe payment receipt is attached and is also in your supplier portal: ${SITE}\n\nDapur Rajawali`;
          const att: { filename: string; content: string; encoding: string; contentType: string }[] = [];
          if (pay.receipt && pay.receipt.id) {
            const { data: blob } = await svc.storage.from("files").download(pay.receipt.id);
            if (blob) { const b = new Uint8Array(await blob.arrayBuffer()); let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
              att.push({ filename: pay.receipt.name || "payment-receipt", content: btoa(bin), encoding: "base64", contentType: pay.receipt.type || blob.type || "application/octet-stream" }); }
          }
          if (!to.length) return json({ ok: true, skipped: true });
          const info = await tx.sendMail({ from, to, cc: FROM, subject, text, attachments: att });
          return json({ id: info.messageId });
        }
        const r = po.receive || {}, c = po.cancelled || {};
        subject = ev === "new" ? `Pesanan baru / New order ${po.no} — hantar ${fmt(po.deliverOn)}` : ev === "cancelled" ? `Pesanan dibatalkan / Order cancelled: ${po.no}` : ev === "issue" ? `Masalah penghantaran / Delivery problem: ${po.no}` : `Diterima / Received: ${po.no}`;
        text = ev === "new"
          ? `Assalamualaikum ${po.vendorName},\n\nPesanan baru daripada Dapur Rajawali. Sila hantar pada ${fmt(po.deliverOn)}.\nNew order from Dapur Rajawali. Please deliver on ${fmt(po.deliverOn)}.${(po.lines || []).some((l: any) => !(l.price > 0)) ? "\nBarang tanpa harga: masukkan jumlah RM semasa hantar. / Items without a price: key in the RM amount when you deliver." : ""}\n\nOrder ${po.no} (by ${po.byName || "Dapur Rajawali"}):\n${lines}${po.estTotal > 0 ? "\nEstimated total: " + rm(po.estTotal) : ""}${po.note ? "\nNote: " + po.note : ""}\n\nLangkah / Steps (supplier portal: ${SITE}):\n1. Tekan "Accept order" / Press "Accept order".\n2. Selepas hantar, tekan "Deliver": sahkan kuantiti setiap barang (atau betulkan), masukkan jumlah RM, dan muat naik gambar barang serta resit.\n   After delivering, press "Deliver": confirm each item's quantity (or correct it), key in the RM amount, and upload photos of the goods and the receipt.\n\nDapur Rajawali`
          : ev === "cancelled" ? `Order ${po.no} for ${fmt(po.deliverOn)} has been cancelled.${c.note ? "\nReason: " + c.note : ""}\n\nDapur Rajawali`
          : ev === "issue" ? `There is a problem with the delivery for ${po.no}.\n${r.note ? "Note: " + r.note : ""}\n\nPlease check and update in the supplier portal: ${SITE}\n\nDapur Rajawali`
          : `Delivery for ${po.no} has been received and confirmed. Thank you.\n\nDapur Rajawali`;
        if (ev === "new") {
          // formal purchase order: HTML email + PDF attachment, copy to the business inbox
          if (!to.length) return json({ ok: true, skipped: true, reason: "vendor has no email" });
          const vend = (vp && vp.data) || {};
          let biz: any = {}; try { const { data: st } = await svc.from("docs").select("data").eq("path", "pub/settings").maybeSingle(); biz = (st && st.data && st.data.biz) || {}; } catch (_) { /* defaults */ }
          const attachments: any[] = [];
          try { const pdf = await poPdf(po, vend, biz); let bin = ""; for (let i = 0; i < pdf.length; i += 0x8000) bin += String.fromCharCode(...pdf.subarray(i, i + 0x8000));
            attachments.push({ filename: `${po.no}.pdf`, content: btoa(bin), encoding: "base64", contentType: "application/pdf" }); } catch (e) { console.error("PO PDF failed", e); }
          const info = await tx.sendMail({ from, to, cc: FROM, subject, text, html: poHtml(po, vend, biz, SITE), attachments });
          console.log("PO sent", po.no, "to", to.join(","), info.messageId);
          return json({ id: info.messageId, to });
        }
      } else return json({ error: "Not allowed" }, 403);
      if (!to.length) return json({ ok: true, skipped: true });
      const info = await tx.sendMail({ from, to, subject, text });
      return json({ id: info.messageId });
    }

    // Everything else: admins only
    if (me.status !== "approved" || !["admin", "super"].includes(me.role)) return json({ error: "Only admins can send email" }, 403);

    // 2) Account approved / rejected → tell the user
    if (body.kind === "member_decision") {
      const { data: t } = await svc.from("members").select("*").eq("id", body.id).maybeSingle();
      if (!t) return json({ error: "User not found" }, 404);
      const ok = t.status === "approved";
      const roleName = ({ staff: "Staff", head: "Department Head", admin: "Admin", super: "Super Admin", vendor: "Vendor / Supplier" } as Record<string, string>)[t.role] || t.role;
      const info = await tx.sendMail({
        from, to: t.email, cc: FROM,
        subject: ok ? "Akaun diluluskan / Account approved — Dapur Rajawali HR" : "Pendaftaran tidak diluluskan / Registration not approved — Dapur Rajawali HR",
        text: ok && t.role === "vendor"
          ? `Assalamualaikum ${t.name || ""},\n\nPendaftaran pembekal anda${t.vendor && t.vendor.bizName ? " (" + t.vendor.bizName + ")" : ""} telah diluluskan.\nYour supplier registration with Dapur Rajawali has been approved.\n\nSign in to the supplier portal to set your prices, receive orders and see payments: ${SITE}\nOrders and payment notices will be emailed to ${(t.vendor && t.vendor.email) || t.email}.\n\nDapur Rajawali`
          : ok
          ? `Assalamualaikum ${t.name || ""},\n\nAkaun anda telah diluluskan sebagai ${roleName}.\nYour account has been approved as ${roleName}.\n\nLog masuk / Sign in: ${SITE}\n\nDapur Rajawali`
          : `Hi ${t.name || ""},\n\nYour registration for Dapur Rajawali HR was not approved.${t.admin_note ? "\nNote: " + t.admin_note : ""}\n\nDapur Rajawali`,
      });
      return json({ id: info.messageId });
    }

    // 3) App emails (contracts, payslips, leave, approvals)
    const to = list(body.to), cc = list(body.cc).filter((x) => !to.includes(x));
    if (!to.length) return json({ error: "No valid recipient" }, 400);
    if (!body.subject) return json({ error: "No subject" }, 400);
    const attachments = (Array.isArray(body.attachments) ? body.attachments : []).slice(0, 8).map((a: Record<string, string>) => ({
      filename: String(a.filename || "file"), content: String(a.content || ""), encoding: "base64",
      contentType: a.mimeType || "application/octet-stream",
    }));
    const info = await tx.sendMail({ from, to, cc, subject: String(body.subject), text: String(body.body || ""), attachments });
    return json({ id: info.messageId });
  } catch (e) {
    return json({ error: (e as Error).message || String(e) }, 500);
  }
});

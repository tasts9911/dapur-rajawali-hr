// Dapur Rajawali HR — sends every email from the business Gmail account.
// Secrets (set in Supabase → Edge Functions → Secrets):
//   GMAIL_USER          dapur.rajawali26@gmail.com
//   GMAIL_APP_PASSWORD  16-character Google app password for that account
//   SITE_URL            https://dapur-rajawali-hr.vercel.app
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.14";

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
        const sl = (sup.lines || []).map((l: any) => `- ${l.name}: ${l.qty} ${l.unit || ""} @ ${rm(l.price)}`).join("\n");
        subject = ev === "accepted" ? `${po.no} accepted by ${po.vendorName}` : `${po.no} delivered by ${po.vendorName}${sup.changed ? " — items/prices changed" : ""}`;
        text = ev === "accepted"
          ? `${po.vendorName} accepted order ${po.no} for delivery on ${fmt(po.deliverOn)}.\n\n${SITE}`
          : `${po.vendorName} recorded the delivery for ${po.no} (${fmt(po.deliverOn)}).\n${sup.changed ? "\nWhat was supplied is DIFFERENT from the order. Please check the receipt.\n" : ""}\nSupplied:\n${sl}\nTotal: ${rm(sup.total)} (ordered estimate ${rm(po.estTotal)})${sup.note ? "\nVendor note: " + sup.note : ""}\n\nCheck and confirm: ${SITE}`;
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

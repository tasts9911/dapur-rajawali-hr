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
      const roleName = ({ staff: "Staff", head: "Department Head", admin: "Admin" } as Record<string, string>)[me.requested_role] || me.requested_role;
      await tx.sendMail({
        from, to,
        subject: `New registration: ${me.name || me.email} (${roleName})`,
        text: `${me.name || ""} <${me.email}> registered on Dapur Rajawali HR as ${roleName}.\nPhone: ${me.phone || "-"}\nNote: ${me.note || "-"}\n\nApprove or reject: ${SITE}/?users=1`,
      });
      await svc.from("members").update({ notified_at: new Date().toISOString() }).eq("id", me.id);
      return json({ ok: true });
    }

    // Everything else: admins only
    if (me.status !== "approved" || !["admin", "super"].includes(me.role)) return json({ error: "Only admins can send email" }, 403);

    // 2) Account approved / rejected → tell the user
    if (body.kind === "member_decision") {
      const { data: t } = await svc.from("members").select("*").eq("id", body.id).maybeSingle();
      if (!t) return json({ error: "User not found" }, 404);
      const ok = t.status === "approved";
      const roleName = ({ staff: "Staff", head: "Department Head", admin: "Admin", super: "Super Admin" } as Record<string, string>)[t.role] || t.role;
      const info = await tx.sendMail({
        from, to: t.email, cc: FROM,
        subject: ok ? "Akaun diluluskan / Account approved — Dapur Rajawali HR" : "Pendaftaran tidak diluluskan / Registration not approved — Dapur Rajawali HR",
        text: ok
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

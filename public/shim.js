/* Dapur Rajawali HR — website layer.
   Signs people in with Google, runs registration + admin approval, and gives the
   HR app the same data/file/email interface it had as a Claude artifact,
   backed by Supabase. */
(function () {
  "use strict";
  const CFG = window.DR_CONFIG || {};
  const ROLE_NAME = { staff: "Staff", head: "Department Head", admin: "Admin", super: "Super Admin", vendor: "Vendor / Supplier" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

  if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY || !window.supabase) {
    document.addEventListener("DOMContentLoaded", () => showGate(`<h2>Not configured yet</h2><p class="small muted">Add the Supabase URL and anon key to config.js.</p>`));
    return;
  }
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
  });
  window.__sb = sb;
  let ME = null; // members row
  let AUTH = null; // auth user

  /* ---------------- data layer (same shape the app already uses) ---------------- */
  const parentOf = (p) => { const i = p.lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i); };
  const idOf = (p) => p.slice(p.lastIndexOf("/") + 1);
  const mkErr = (e) => {
    const x = new Error((e && (e.message || e.error_description)) || String(e));
    x.code = e && (e.code === "42501" || /row-level security|permission/i.test(e.message || "")) ? "permission_denied" : (e && e.code) || "error";
    return x;
  };
  const docSnap = (path, row) => ({ id: idOf(path), exists: !!row, ref: { path }, data: () => (row ? clone(row.data) : undefined) });
  const colSnap = (rows) => {
    const docs = rows.map((r) => docSnap(r.path, r));
    return { docs, size: docs.length, empty: !docs.length, forEach: (f) => docs.forEach(f) };
  };
  const cleanObj = (o) => JSON.parse(JSON.stringify(o == null ? {} : o));

  async function getDoc(path) {
    const { data, error } = await sb.from("docs").select("path,data").eq("path", path).maybeSingle();
    if (error) throw mkErr(error);
    return docSnap(path, data);
  }
  async function getCol(path) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("docs").select("path,data").eq("parent", path).order("path").range(from, from + 999);
      if (error) throw mkErr(error);
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return colSnap(rows);
  }
  function guard(path) {
    if (window.__drReadOnly) { const e = new Error("This is a view-only preview. Nothing was changed."); e.code = "readonly"; throw e; }
    const c = window.__drCtx; if (c && !c.paths.includes(path)) c.paths.push(path);
  }
  async function setDoc(path, obj) {
    guard(path);
    const { error } = await sb.from("docs").upsert({ path, parent: parentOf(path), data: cleanObj(obj) });
    if (error) throw mkErr(error);
    notify(path);
  }
  async function mergeDoc(path, patch) {
    guard(path);
    const { error } = await sb.rpc("doc_merge", { p_path: path, p_patch: cleanObj(patch) });
    if (error) throw mkErr(error);
    notify(path);
  }
  async function delDoc(path) {
    guard(path);
    const { error } = await sb.from("docs").delete().eq("path", path);
    if (error) throw mkErr(error);
    notify(path);
  }
  const newId = () => { const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"; const r = crypto.getRandomValues(new Uint8Array(20)); return Array.from(r, (b) => a[b % 62]).join(""); };

  /* live updates: one realtime channel, listeners re-read what changed */
  const listeners = new Set();
  function notify(path) {
    const par = parentOf(path);
    listeners.forEach((l) => { if ((l.kind === "doc" && l.path === path) || (l.kind === "col" && l.path === par)) refresh(l); });
  }
  function refresh(l, wait) {
    clearTimeout(l.t);
    l.t = setTimeout(async () => {
      if (!l.on) return;
      try { const s = l.kind === "doc" ? await getDoc(l.path) : await getCol(l.path); if (l.on) l.cb(s); }
      catch (e) { if (l.on && l.eb) l.eb(e); }
    }, wait == null ? 150 : wait);
  }
  function listen(kind, path, cb, eb) {
    const l = { kind, path, cb, eb, on: true };
    listeners.add(l);
    refresh(l, 0);
    return () => { l.on = false; clearTimeout(l.t); listeners.delete(l); };
  }
  let channel = null;
  function startRealtime() {
    if (channel) return;
    channel = sb.channel("docs-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "docs" }, (p) => {
        const path = (p.new && p.new.path) || (p.old && p.old.path);
        if (path) notify(path);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "members" }, () => { if (usersOpen) loadUsers(); refreshBadge(); })
      .subscribe();
    // safety net if the live connection drops
    setInterval(() => { if (document.visibilityState === "visible") listeners.forEach((l) => refresh(l, Math.random() * 3000)); }, 120000);
  }

  const db = {
    doc(path) {
      return {
        path, id: idOf(path),
        get: () => getDoc(path),
        set: (o) => setDoc(path, o),
        update: (o) => mergeDoc(path, o),
        delete: () => delDoc(path),
        onSnapshot: (cb, eb) => listen("doc", path, cb, eb),
      };
    },
    collection(path) {
      return {
        path,
        get: () => getCol(path),
        add: async (o) => { const id = newId(); await setDoc(`${path}/${id}`, o); return { id, path: `${path}/${id}` }; },
        doc: (id) => db.doc(`${path}/${id || newId()}`),
        onSnapshot: (cb, eb) => listen("col", path, cb, eb),
      };
    },
  };

  /* ---------------- files ---------------- */
  let lastFileInput = "";
  document.addEventListener("change", (e) => { const t = e.target; if (t && t.type === "file") lastFileInput = t.id || ""; }, true);
  function uploadFolder() {
    const appS = typeof S !== "undefined" ? S : null; // the app's state object
    const isAdmin = ME && ["admin", "super"].includes(ME.role);
    if (!isAdmin) return ME.app_uid;
    if (appS && appS.mode === "admin") {
      if (lastFileInput === "pnProofFile" && appS.payNowU) return appS.payNowU;
      if ((lastFileInput === "receiptFile" || /^docUp_/.test(lastFileInput)) && appS.openStaff) return appS.openStaff;
      return "admin";
    }
    return ME.app_uid;
  }
  const assets = {
    async upload(file) {
      if (window.__drReadOnly) throw Object.assign(new Error("This is a view-only preview."), { code: "readonly" });
      const ext = ((file.name || "").match(/\.[A-Za-z0-9]{1,6}$/) || [""])[0].toLowerCase();
      const id = `${uploadFolder()}/${crypto.randomUUID()}${ext}`;
      const { error } = await sb.storage.from("files").upload(id, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (error) throw mkErr(error);
      return { id, contentType: file.type || "application/octet-stream", sizeBytes: file.size, name: file.name };
    },
  };
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function (u, o) {
    if (typeof u === "string" && u.startsWith("/_blob/")) {
      const id = decodeURIComponent(u.slice(7));
      const { data, error } = await sb.storage.from("files").download(id);
      if (error || !data) return new Response(null, { status: 404 });
      return new Response(data, { status: 200, headers: { "content-type": data.type || "application/octet-stream" } });
    }
    return nativeFetch(u, o);
  };

  /* ---------------- downloads ---------------- */
  const downloads = {
    async save({ filename, data, mimeType }) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType || (/\.pdf$/i.test(filename) ? "application/pdf" : /\.html?$/i.test(filename) ? "text/html" : /\.csv$/i.test(filename) ? "text/csv" : "application/octet-stream") });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = filename || "download";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    },
  };

  /* ---------------- email (sent by the server from the business Gmail) ---------------- */
  const mcp = {
    async callTool(server, tool, args) {
      if (server !== "Gmail") throw Object.assign(new Error("Not available"), { code: "server_not_connected" });
      if (tool === "search_threads") {
        // The app checks which Gmail account sends. On the website the server always sends from the business account.
        const acct = CFG.MAIL_FROM || "dapur.rajawali26@gmail.com";
        return { payload: { threads: [{ viewUrl: `https://mail.google.com/mail/?authuser=${encodeURIComponent(acct)}` }] } };
      }
      if (tool === "send_message") {
        const { data, error } = await sb.functions.invoke("send-mail", { body: { kind: "mail", ...args } });
        if (error) { let m = error.message; try { const j = await error.context.json(); m = j.error || m; } catch (_) {} throw new Error(m); }
        if (data && data.error) throw new Error(data.error);
        return { payload: { id: (data && data.id) || "" } };
      }
      throw new Error("Unsupported email action");
    },
  };

  /* ---------------- the interface the app calls ---------------- */
  const user = {
    id: async () => ME && ME.app_uid,
    isOwner: async () => !!(ME && ME.status === "approved" && ["admin", "super"].includes(ME.role)),
    me: async () => ({ name: (ME && ME.name) || (AUTH && AUTH.user_metadata && AUTH.user_metadata.full_name) || "", email: (ME && ME.email) || "", avatarUrl: (ME && ME.avatar) || "" }),
  };
  const permissions = { state: async () => "granted" };
  window.claude = {
    use: async (name) => ({ user, db, downloads, assets, mcp, permissions }[name] || null),
  };

  /* ---------------- sign-in gate, registration, approval ---------------- */
  const logoSrc = () => { const i = document.getElementById("logoImg"); if (i && i.src && i.getAttribute("src")) return i.src; try { return typeof LOGO !== "undefined" ? LOGO : ""; } catch (_) { return ""; } };
  // Old in-artifact admin sign-in codes are replaced by Users approval on the website.
  document.addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = '[data-act="admCodeOpen"],[data-act="accCode"]{display:none!important}' +
      '@media (max-width:640px){.top-in{gap:8px}.top-in .brand{min-width:0;flex:1 1 auto}.top-in .brand b{font-size:.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}.top-in .brand small{display:none}.top-in .sp{display:none}.top-in .pill-btn{padding:4px 8px;font-size:.7rem}#homeBtn .hb-t{display:none}.top-in > span{margin-right:0!important;gap:6px!important}}'; document.head.appendChild(st); });
  function showGate(inner) {
    let g = document.getElementById("gate");
    if (!g) {
      g = document.createElement("div"); g.id = "gate";
      g.style.cssText = "position:fixed;inset:0;z-index:900;background:var(--bg,#F3F2EE);overflow:auto;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px";
      document.body.appendChild(g);
    }
    g.innerHTML = `<div style="width:100%;max-width:460px;display:flex;flex-direction:column;gap:14px">
      <div style="background:var(--bar,#0F0E0B);color:var(--bar-ink,#F2E3B8);border-radius:14px;padding:18px;display:flex;gap:14px;align-items:center">
        ${logoSrc() ? `<img src="${logoSrc()}" alt="" style="height:52px;border-radius:8px">` : ""}
        <div><b style="color:var(--bar-gold,#E2B649);font-size:1.15rem">Dapur Rajawali HR</b><div style="font-size:.8rem;opacity:.8">TASTS GROUP ENTERPRISE</div></div></div>
      <div class="card">${inner}</div></div>`;
    return g;
  }
  const hideGate = () => { const g = document.getElementById("gate"); if (g) g.remove(); };
  const gToast = (m) => { if (typeof toast === "function") toast(m); else alert(m); };

  async function signIn() {
    await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
  }
  async function signOut() { await sb.auth.signOut(); location.href = location.origin + location.pathname; }
  window.__drSignOut = signOut;

  function loginScreen(msg) {
    const g = showGate(`<h2>Sign in</h2>
      <p class="small muted">Use your Google account (Gmail). New here? Sign in first, then fill in the short registration form. The owner approves every account before it can be used.</p>
      ${msg ? `<div class="banner bad"><div><span class="small">${esc(msg)}</span></div></div>` : ""}
      <button class="btn gold" id="gSignIn" style="display:flex;gap:10px;align-items:center;justify-content:center">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Continue with Google</button>`);
    g.querySelector("#gSignIn").onclick = signIn;
  }

  function registerScreen() {
    const n = ME.name || (AUTH.user_metadata && AUTH.user_metadata.full_name) || "";
    const g = showGate(`<h2>Register</h2>
      <p class="small muted">Signed in as <b>${esc(ME.email)}</b>. Tell us who you are. Your account stays locked until the owner approves it.</p>
      ${ME.status === "rejected" ? `<div class="banner bad"><div><b class="t">Your last registration was not approved</b><span class="small">${esc(ME.admin_note || "You can correct your details and send it again.")}</span></div></div>` : ""}
      <div class="form">
        <label class="fld full"><span>Full name (as in IC) <b class="req">*</b></span><input id="rgName" value="${esc(n)}" style="text-transform:uppercase"></label>
        <label class="fld full"><span>Phone number <b class="req">*</b></span><input id="rgPhone" type="tel" value="${esc(ME.phone || "")}" placeholder="e.g. 012-3456789"></label>
        <label class="fld full"><span>Register as <b class="req">*</b></span><select id="rgRole">
          <option value="">Choose…</option><option value="staff">Staff</option><option value="head">Department Head</option><option value="admin">Admin (office / management)</option><option value="vendor">Vendor / Supplier</option></select></label>
        <div id="rgVendor" class="full" style="display:none;grid-column:1/-1"><div class="form">
          <label class="fld full"><span>Business type <b class="req">*</b></span><select id="vType"><option value="company">Registered business (SSM)</option><option value="freelance">Freelance / individual</option></select></label>
          <label class="fld full vco"><span>Business name (as registered with SSM) <b class="req">*</b></span><input id="vBiz" style="text-transform:uppercase"></label>
          <label class="fld full vco"><span>SSM registration no. <b class="req">*</b></span><input id="vSsm" placeholder="e.g. 202601234567 or AS0522733-H"></label>
          <label class="fld full vfr" style="display:none"><span>MyKad no. <b class="req">*</b></span><input id="vIc" inputmode="numeric" placeholder="e.g. 900101-11-1234"></label>
          <label class="fld full"><span>What do you supply? <b class="req">*</b></span><input id="vSup" placeholder="e.g. vegetables, chicken, dry goods, ice"></label>
          <label class="fld full"><span>Business / pickup address</span><input id="vAddr"></label>
          <label class="fld"><span>Bank</span><input id="vBank" placeholder="e.g. Maybank"></label>
          <label class="fld"><span>Account no.</span><input id="vAcc" inputmode="numeric"></label>
          <p class="tiny muted full">You'll upload your SSM certificate in the supplier portal after approval.</p></div></div>
        <label class="fld full"><span>Position or note for the owner (optional)</span><input id="rgNote" value="${esc(ME.note || "")}" placeholder="e.g. Kitchen Helper, referred by Chef Ali"></label>
      </div>
      <div class="row" style="justify-content:space-between"><button class="btn ghost" id="rgOut">Sign out</button><button class="btn gold" id="rgSend">Send for approval</button></div>`);
    if (ME.requested_role) g.querySelector("#rgRole").value = ME.requested_role;
    const vd = ME.vendor || {}, $g = (q) => g.querySelector(q);
    $g("#vType").value = vd.type || "company"; $g("#vBiz").value = vd.bizName || ""; $g("#vSsm").value = vd.ssm || ""; $g("#vIc").value = vd.ic || ""; $g("#vSup").value = vd.supplies || ""; $g("#vAddr").value = vd.address || ""; $g("#vBank").value = vd.bank || ""; $g("#vAcc").value = vd.account || "";
    const syncV = () => { const isV = $g("#rgRole").value === "vendor", co = $g("#vType").value === "company"; $g("#rgVendor").style.display = isV ? "" : "none"; g.querySelectorAll(".vco").forEach((x) => (x.style.display = co ? "" : "none")); g.querySelectorAll(".vfr").forEach((x) => (x.style.display = co ? "none" : "")); $g("#rgNote").closest("label").querySelector("span").textContent = isV ? "Note for the owner (optional)" : "Position or note for the owner (optional)"; };
    $g("#rgRole").onchange = syncV; $g("#vType").onchange = syncV; syncV();
    g.querySelector("#rgOut").onclick = signOut;
    g.querySelector("#rgSend").onclick = async (ev) => {
      const name = g.querySelector("#rgName").value.trim(), phone = g.querySelector("#rgPhone").value.trim(), role = g.querySelector("#rgRole").value, note = g.querySelector("#rgNote").value.trim();
      if (!name || !phone || !role) return gToast("Fill in your name, phone and what you're registering as.");
      let vendor = null;
      if (role === "vendor") {
        vendor = { type: $g("#vType").value, bizName: $g("#vBiz").value.trim().toUpperCase(), ssm: $g("#vSsm").value.trim().toUpperCase(), ic: $g("#vIc").value.trim(), supplies: $g("#vSup").value.trim(), address: $g("#vAddr").value.trim(), bank: $g("#vBank").value.trim(), account: $g("#vAcc").value.trim() };
        if (vendor.type === "company" && (!vendor.bizName || !vendor.ssm)) return gToast("Enter the business name and SSM registration number.");
        if (vendor.type === "freelance" && vendor.ic.replace(/\D/g, "").length !== 12) return gToast("Enter your 12-digit MyKad number.");
        if (!vendor.supplies) return gToast("Tell us what you supply.");
      }
      ev.target.disabled = true;
      const { error } = await sb.rpc("submit_registration", { p_name: name, p_phone: phone, p_role: role, p_note: note, p_vendor: vendor });
      if (error) { ev.target.disabled = false; return gToast(error.message); }
      sb.functions.invoke("send-mail", { body: { kind: "registration" } }).catch(() => {});
      await loadMe(); route();
    };
  }

  function pendingScreen() {
    const g = showGate(`<h2>Waiting for approval</h2>
      <p class="small">Thanks, <b>${esc(ME.name || ME.email)}</b>. You registered as <b>${esc(ROLE_NAME[ME.requested_role] || "")}</b>.</p>
      <p class="small muted">The owner has been told. This page opens by itself once your account is approved; you'll also get an email at ${esc(ME.email)}.</p>
      <div class="row" style="justify-content:space-between"><button class="btn ghost" id="pdOut">Sign out</button><span class="row"><button class="btn" id="pdEdit">Edit details</button><button class="btn gold" id="pdCheck">Check again</button></span></div>`);
    g.querySelector("#pdOut").onclick = signOut;
    g.querySelector("#pdEdit").onclick = registerScreen;
    g.querySelector("#pdCheck").onclick = async () => { await loadMe(); route(); };
  }
  function blockedScreen() {
    const g = showGate(`<h2>${ME.status === "disabled" ? "Account switched off" : "Registration not approved"}</h2>
      <p class="small muted">${esc(ME.admin_note || "Contact the owner if you think this is a mistake.")}</p>
      <div class="row" style="justify-content:space-between"><button class="btn ghost" id="bkOut">Sign out</button>${ME.status === "rejected" ? `<button class="btn" id="bkAgain">Register again</button>` : ""}</div>`);
    g.querySelector("#bkOut").onclick = signOut;
    const a = g.querySelector("#bkAgain"); if (a) a.onclick = registerScreen;
  }

  async function loadMe() {
    for (let i = 0; i < 4; i++) {
      const { data } = await sb.from("members").select("*").eq("id", AUTH.id).maybeSingle();
      if (data) { ME = data; return ME; }
      await new Promise((r) => setTimeout(r, 700));
    }
    ME = null; return null;
  }

  let started = false, pollT = null;
  function route() {
    clearInterval(pollT);
    if (!ME) return loginScreen("Your account couldn't be set up. Try again in a minute.");
    if (ME.status === "approved") return startApp();
    if (ME.status === "pending") {
      if (!ME.requested_role || !ME.registered_at) return registerScreen();
      pendingScreen();
      pollT = setInterval(async () => { await loadMe(); if (ME && ME.status !== "pending") route(); }, 20000);
      return;
    }
    blockedScreen();
  }
  function startApp() {
    hideGate();
    if (started) return; started = true;
    window.__drMe = ME;
    if (ME.role === "vendor") { addHeaderButtons(); return startVendor(); }
    startRealtime();
    addHeaderButtons();
    window.__appReady = true;
    if (typeof window.__startApp === "function") window.__startApp();
    if (/[?&]users=1/.test(location.search) && isAdmin()) openUsers();
  }

  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.body.appendChild(s); }); }
  function startVendor() {
    startRealtime();
    ["#tabs", "#bnav", "#modeBtn", "#homeBtn"].forEach((q) => { const e = document.querySelector(q); if (e) { e.hidden = true; e.style.display = "none"; } });
    loadScript("/vendor.js?v=" + Date.now()).then(() => window.__vendorStart && window.__vendorStart(sb, ME)).catch(() => gToast("Couldn't load the supplier portal. Reload the page."));
  }
  /* activity log: one entry per action, readable by its author (and the person it is about) and by admins */
  window.__drLog = async function (action, extra) {
    if (!ME || ME.status !== "approved" || window.__drReadOnly) return;
    const d = Object.assign({ by: ME.app_uid, byName: ME.name || ME.email, role: ME.role, action, at: new Date().toISOString() }, extra || {});
    try { await sb.from("docs").insert({ path: "log/" + Date.now().toString(36) + newId().slice(0, 6), parent: "log", data: JSON.parse(JSON.stringify(d)) }); } catch (_) {}
  };
  async function init() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      const p = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
      return loginScreen(p.get("error_description") || h.get("error_description") || "");
    }
    AUTH = session.user;
    await loadMe();
    if (location.search.includes("code=")) history.replaceState(null, "", location.pathname + (/[?&]users=1/.test(location.search) ? "?users=1" : ""));
    route();
  }
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT" && started) location.reload(); });

  /* ---------------- header: Users (admins) + Sign out ---------------- */
  const isAdmin = () => ME && ME.status === "approved" && ["admin", "super"].includes(ME.role);
  function addHeaderButtons() {
    const bar = document.querySelector(".top-in"); if (!bar) return;
    const anchor = document.getElementById("homeBtn") || document.getElementById("modeBtn");
    const wrap = document.createElement("span"); wrap.style.cssText = "display:inline-flex;gap:8px;margin-right:8px";
    if (isAdmin()) wrap.innerHTML += `<button class="pill-btn" id="usersBtn" type="button">Users <b id="usersBadge" style="display:none;background:var(--bar-gold,#E2B649);color:#0F0E0B;border-radius:999px;padding:0 6px;margin-left:4px;font-size:.72rem"></b></button>`;
    wrap.innerHTML += `<button class="pill-btn" id="outBtn" type="button" title="${esc(ME.email)}">Sign out</button>`;
    bar.insertBefore(wrap, anchor || null);
    const u = document.getElementById("usersBtn"); if (u) u.onclick = openUsers;
    document.getElementById("outBtn").onclick = signOut;
    refreshBadge();
  }
  async function refreshBadge() {
    if (!isAdmin()) return;
    const { count } = await sb.from("members").select("id", { count: "exact", head: true }).eq("status", "pending").not("registered_at", "is", null);
    const b = document.getElementById("usersBadge"); if (b) { b.textContent = count || ""; b.style.display = count ? "inline-block" : "none"; }
  }

  /* ---------------- Users screen ---------------- */
  let usersOpen = false, USERS = [], STAFFREC = [];
  function usersHost() {
    let h = document.getElementById("usersModal");
    if (!h) { h = document.createElement("div"); h.id = "usersModal"; document.body.appendChild(h); }
    return h;
  }
  async function openUsers() { usersOpen = true; await loadUsers(); }
  function closeUsers() { usersOpen = false; usersHost().innerHTML = ""; }
  async function loadUsers() {
    const [{ data: m }, { data: d }] = await Promise.all([
      sb.from("members").select("*").order("created_at", { ascending: false }),
      sb.from("docs").select("path,data").eq("parent", "self"),
    ]);
    USERS = m || [];
    STAFFREC = (d || []).map((r) => ({ uid: r.path.slice(5), name: (r.data && r.data.fullName) || "(no name)", email: (r.data && r.data.email) || "" }));
    drawUsers(); refreshBadge();
  }
  function drawUsers() {
    if (!usersOpen) return;
    const sup = ME.role === "super";
    const order = { pending: 0, approved: 1, rejected: 2, disabled: 3 };
    const rows = USERS.slice().sort((a, b) => (order[a.status] - order[b.status]) || String(b.registered_at || b.created_at).localeCompare(String(a.registered_at || a.created_at)));
    const linked = new Set(USERS.map((u) => u.app_uid));
    const chip = (s) => `<span class="chip ${s === "approved" ? "ok" : s === "pending" ? "gold" : "bad"}">${s === "pending" ? "Waiting" : s[0].toUpperCase() + s.slice(1)}</span>`;
    const card = (u) => {
      const self = u.id === ME.id, seed = ["tasts90@gmail.com", "dapur.rajawali26@gmail.com"].includes(u.email);
      const locked = self || seed || (!sup && ["admin", "super"].includes(u.role));
      const roleOpts = ["staff", "head", "admin", "super", "vendor"].map((r) => `<option value="${r}" ${u.role === r ? "selected" : ""} ${!sup && (r === "admin" || r === "super") ? "disabled" : ""}>${ROLE_NAME[r]}</option>`).join("");
      const recOpts = [`<option value="${esc(u.app_uid)}">${STAFFREC.some((s) => s.uid === u.app_uid) ? "Linked: " + esc((STAFFREC.find((s) => s.uid === u.app_uid) || {}).name) : "New record (fills in the staff form)"}</option>`]
        .concat(STAFFREC.filter((s) => s.uid !== u.app_uid && !linked.has(s.uid)).map((s) => `<option value="${esc(s.uid)}">Existing staff: ${esc(s.name)}${s.email ? " · " + esc(s.email) : ""}</option>`)).join("");
      const waiting = u.status === "pending" && !u.registered_at;
      return `<div class="card" style="background:var(--sunk);gap:8px" data-uid="${u.id}">
        <div class="row between" style="gap:10px;flex-wrap:wrap"><div style="display:flex;gap:10px;align-items:center">${u.avatar ? `<img src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer" style="width:36px;height:36px;border-radius:50%">` : ""}<div><b>${esc(u.name || "(no name yet)")}</b><br><span class="small muted">${esc(u.email)}${u.phone ? " · " + esc(u.phone) : ""}</span></div></div>
        <div class="row" style="gap:6px">${chip(u.status)}<span class="chip">${ROLE_NAME[u.role]}</span></div></div>
        ${seed ? "" : waiting ? `<p class="small muted">Signed in but hasn't sent the registration form yet.</p>` : `<p class="small">Registered as <b>${esc(ROLE_NAME[u.requested_role] || "—")}</b>${u.registered_at ? ` · ${new Date(u.registered_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}${u.note ? ` · “${esc(u.note)}”` : ""}</p>`}
        ${u.vendor ? `<div class="small" style="background:var(--card,#fff);border-radius:8px;padding:8px 10px;line-height:1.6"><b>${u.vendor.type === "company" ? "Registered business" : "Freelance"}</b>${u.vendor.bizName ? ` · ${esc(u.vendor.bizName)}` : ""}${u.vendor.ssm ? ` · SSM <b>${esc(u.vendor.ssm)}</b>` : ""}${u.vendor.ic ? ` · MyKad ${esc(u.vendor.ic)}` : ""}<br>Supplies: ${esc(u.vendor.supplies || "—")}${u.vendor.address ? `<br>Address: ${esc(u.vendor.address)}` : ""}${u.vendor.bank ? `<br>Bank: ${esc(u.vendor.bank)} ${esc(u.vendor.account || "")}` : ""}</div>` : ""}
        ${u.status === "approved" && ["staff", "head"].includes(u.role) ? `<label class="check" style="margin:0"><input type="checkbox" data-order="${u.id}" ${u.can_order ? "checked" : ""}><span>Can order groceries from vendors (e.g. Head of Chef)</span></label>` : ""}
        ${locked ? `<p class="tiny muted">${self ? "This is you." : seed ? "Owner account: always Super Admin." : "Only a Super Admin can change admin accounts."}</p>` : `
        <div class="form"><label class="fld"><span>Access</span><select data-f="role">${roleOpts}</select></label>
        <label class="fld"><span>Staff record</span><select data-f="app">${recOpts}</select></label>
        <label class="fld full"><span>Note (shown to them if rejected)</span><input data-f="note" value="${esc(u.admin_note || "")}"></label></div>
        <div class="row" style="gap:8px;flex-wrap:wrap">
          ${u.status !== "approved" ? `<button class="btn gold sm" data-do="approved">Approve</button>` : `<button class="btn sm" data-do="approved">Save changes</button>`}
          ${u.status === "pending" ? `<button class="btn danger sm" data-do="rejected">Reject</button>` : ""}
          ${u.status === "approved" ? `<button class="btn danger sm" data-do="disabled">Switch off</button>` : ""}
          ${u.status === "disabled" || u.status === "rejected" ? `<button class="btn sm ghost" data-do="pending">Move back to waiting</button>` : ""}
        </div>`}</div>`;
    };
    const pend = rows.filter((u) => u.status === "pending" && u.registered_at).length;
    usersHost().innerHTML = `<div class="scrim" id="usersScrim"><div class="sheet" role="dialog" aria-modal="true" style="max-width:760px">
      <div class="row between" style="flex-wrap:nowrap;align-items:flex-start;gap:12px"><div><h2>Users</h2><p class="small muted">${pend ? `${pend} waiting for approval. ` : ""}Anyone with a Google account can register; nobody gets in until you approve them. Staff and Department Heads see only their own records; Admins see everything.</p></div><button class="btn ghost" id="usersX" aria-label="Close">✕</button></div>
      ${rows.map(card).join("") || `<div class="empty">No users yet.</div>`}
      ${sup ? `<div class="card" style="gap:6px"><h3>Bring in data from the old app</h3><p class="small muted">One time only. Choose the file <b>dapur-rajawali-hr-data.json</b>. Staff, contracts, attendance, pay, settings and uploaded documents are copied in. Staff are linked to their login automatically when they sign in with the same Gmail.</p><label class="btn sm" style="cursor:pointer;align-self:flex-start">Choose data file<input type="file" id="importFile" accept="application/json,.json" hidden></label><span class="small" id="importMsg"></span></div>` : ""}</div></div>`;
    document.getElementById("usersX").onclick = closeUsers;
    document.getElementById("usersScrim").onclick = (e) => { if (e.target.id === "usersScrim") closeUsers(); };
    usersHost().querySelectorAll("[data-do]").forEach((b) => (b.onclick = () => decide(b)));
    usersHost().querySelectorAll("[data-order]").forEach((c) => (c.onchange = async () => { const u = USERS.find((x) => x.id === c.dataset.order); const { error } = await sb.rpc("admin_set_can_order", { p_id: c.dataset.order, p_can: c.checked }); if (error) { c.checked = !c.checked; return gToast(error.message); } gToast(c.checked ? `${u.name}: can now order groceries` : `${u.name}: ordering switched off`); window.__drLog(c.checked ? "Allowed grocery ordering" : "Removed grocery ordering", { about: u.app_uid, aboutName: u.name }); await loadUsers(); }));
    const imp = document.getElementById("importFile"); if (imp) imp.onchange = () => importData(imp.files[0]);
  }
  async function decide(btn) {
    const box = btn.closest("[data-uid]"); const id = box.dataset.uid; const u = USERS.find((x) => x.id === id);
    const status = btn.dataset.do, role = box.querySelector('[data-f="role"]').value, app = box.querySelector('[data-f="app"]').value, note = box.querySelector('[data-f="note"]').value;
    btn.disabled = true;
    const { error } = await sb.rpc("admin_set_member", { p_id: id, p_status: status, p_role: role, p_app_uid: app, p_note: note });
    if (error) { btn.disabled = false; return gToast(error.message); }
    if (status === "approved" && role === "vendor") {
      const app2 = app || u.app_uid, v = u.vendor || {};
      const { data: ex } = await sb.from("docs").select("data").eq("path", "vend/" + app2).maybeSingle();
      const prof = Object.assign({ name: u.name, email: u.email, phone: u.phone, createdAt: new Date().toISOString() }, v, (ex && ex.data) || {}, { active: true, approvedAt: new Date().toISOString() });
      await sb.from("docs").upsert({ path: "vend/" + app2, parent: "vend", data: prof });
    }
    if (role === "vendor" && status !== "approved") { const app2 = app || u.app_uid; await sb.rpc("doc_merge", { p_path: "vend/" + app2, p_patch: { active: false } }); }
    window.__drLog(status === "approved" ? (u.status === "approved" ? "Changed user access" : "Approved user") : status === "rejected" ? "Rejected registration" : status === "disabled" ? "Switched off user" : "Moved user back to waiting", { about: app || u.app_uid, aboutName: u.name || u.email, detail: ROLE_NAME[role] });
    if ((status === "approved" && u.status !== "approved") || (status === "rejected" && u.status !== "rejected"))
      sb.functions.invoke("send-mail", { body: { kind: "member_decision", id } }).then((r) => { if (r.error) gToast("Saved, but the email didn't send."); }).catch(() => {});
    gToast(status === "approved" ? `${u.name || u.email}: approved as ${ROLE_NAME[role]}` : status === "rejected" ? "Registration rejected" : status === "disabled" ? "Account switched off" : "Saved");
    await loadUsers();
  }

  async function importData(file) {
    const msg = (t) => { const m = document.getElementById("importMsg"); if (m) m.textContent = t; };
    if (!file) return;
    let bundle; try { bundle = JSON.parse(await file.text()); } catch (_) { return msg("That isn't a valid data file."); }
    if (!bundle || bundle.kind !== "dapur-rajawali-hr-export") return msg("That isn't the Dapur Rajawali export file.");
    if (!confirm(`Copy ${bundle.docs.length} records and ${bundle.files.length} files into the website? Records with the same name are replaced.`)) return;
    let n = 0;
    for (const f of bundle.files || []) {
      msg(`Uploading files ${++n}/${bundle.files.length}…`);
      const bin = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
      const { error } = await sb.storage.from("files").upload(f.path, new Blob([bin], { type: f.contentType || "application/octet-stream" }), { upsert: true, contentType: f.contentType || undefined });
      if (error) return msg("File upload failed: " + error.message);
    }
    const docs = bundle.docs || [];
    for (let i = 0; i < docs.length; i += 50) {
      msg(`Copying records ${Math.min(i + 50, docs.length)}/${docs.length}…`);
      const { error } = await sb.from("docs").upsert(docs.slice(i, i + 50).map((d) => ({ path: d.path, parent: parentOf(d.path), data: d.data })));
      if (error) return msg("Copy failed: " + error.message);
    }
    msg("Done. Reloading…"); setTimeout(() => location.reload(), 1200);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();

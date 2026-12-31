/* Dapur Rajawali HR — website layer.
   Signs people in with Google, runs registration + admin approval, and gives the
   HR app the same data/file/email interface it had as a Claude artifact,
   backed by Supabase. */
(function () {
  "use strict";
  const CFG = window.DR_CONFIG || {};
  const SUPPLY_CATS = [["V", "Sayur & herba (vegetables)"], ["B", "Buah (fruit)"], ["A", "Ayam, daging & telur"], ["L", "Ikan & makanan laut"], ["K", "Barang kering (beras, tepung, gula, mi)"], ["R", "Rempah, sos & perasa"], ["S", "Susu, santan & sejuk beku"], ["M", "Minuman & ais"], ["P", "Pembungkusan & pakai buang"], ["G", "Gas memasak (LPG)"], ["C", "Bahan pencuci & kebersihan"], ["O", "Lain-lain (other)"]];
  const MY_BANKS = ["Maybank", "CIMB Bank", "Public Bank", "RHB Bank", "Hong Leong Bank", "AmBank", "Bank Islam", "Bank Rakyat", "BSN (Bank Simpanan Nasional)", "Bank Muamalat", "Affin Bank", "Alliance Bank", "OCBC Bank", "UOB Bank", "HSBC Bank", "Standard Chartered", "Agrobank", "Al Rajhi Bank", "MBSB Bank", "Kuwait Finance House", "GXBank", "AEON Bank", "Boost Bank"];
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

  /* ---- Several files in one upload box: photos and PDFs are combined into one PDF (in the order chosen) ----
     Every upload box allows choosing more than one file, except the logo, data import and contract template,
     and the delivery photo/receipt boxes, which already keep each file separately. */
  const SINGLE = new Set(["logoFile", "importFile", "tplFile", "vPhotoFiles", "vRcptFiles"]);
  document.addEventListener("click", (e) => { const t = e.target; if (t && t.tagName === "INPUT" && t.type === "file" && !SINGLE.has(t.id)) t.multiple = true; }, true);
  let pdfLibP = null;
  const loadPdfLib = () => pdfLibP || (pdfLibP = new Promise((res, rej) => { if (window.PDFLib) return res(window.PDFLib); const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js"; s.onload = () => res(window.PDFLib); s.onerror = () => { pdfLibP = null; rej(new Error("PDF tool didn't load")); }; document.head.appendChild(s); }));
  function imageToJpeg(file, max = 1800) { return new Promise((res, rej) => { const url = URL.createObjectURL(file); const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob((b) => (b ? b.arrayBuffer().then((ab) => res({ bytes: ab, w: c.width, h: c.height })) : rej(new Error("image"))), "image/jpeg", 0.82); }; img.onerror = () => { URL.revokeObjectURL(url); rej(new Error(`${file.name} couldn't be read as a photo`)); }; img.src = url; }); }
  async function combineFiles(files) {
    const { PDFDocument } = await loadPdfLib(); const out = await PDFDocument.create();
    for (const f of files) {
      if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) { const src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true }); (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p)); }
      else if (/^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name)) { const j = await imageToJpeg(f); const im = await out.embedJpg(j.bytes); const W = 595.28, H = 841.89, m = 24; const k = Math.min((W - 2 * m) / j.w, (H - 2 * m) / j.h, 1.5); const pg = out.addPage([W, H]); pg.drawImage(im, { x: (W - j.w * k) / 2, y: (H - j.h * k) / 2, width: j.w * k, height: j.h * k }); }
      else throw new Error(`${f.name}: only photos and PDFs can be combined`);
    }
    const bytes = await out.save(); const base = (files[0].name || "document").replace(/\.[^.]+$/, "");
    return new File([bytes], `${base} (+${files.length - 1} more).pdf`, { type: "application/pdf" });
  }
  document.addEventListener("change", async (e) => {
    const t = e.target; if (!t || t.tagName !== "INPUT" || t.type !== "file" || SINGLE.has(t.id) || t.__combined || !t.files || t.files.length < 2) { if (t) t.__combined = false; return; }
    e.stopImmediatePropagation(); const files = [...t.files];
    const toastFn = window.toast || gToast; try { toastFn(`Combining ${files.length} files into one PDF…`); } catch (_) {}
    try { const merged = await combineFiles(files); if (merged.size > 20 * 1024 * 1024) throw new Error("The combined file is over 20 MB — use fewer or smaller photos.");
      const dt = new DataTransfer(); dt.items.add(merged); t.files = dt.files; t.__combined = true; t.dispatchEvent(new Event("change", { bubbles: true })); }
    catch (er) { t.value = ""; try { toastFn((er && er.message) || "Couldn't combine the files. Try one at a time."); } catch (_) {} }
  }, true);
  const PAY_TERMS = [["COD", "COD (cash on delivery)"], ["15", "15 days"], ["30", "30 days"], ["45", "45 days"], ["90", "90 days"]];
  const VTYPE = { enterprise: "Enterprise (SSM)", sdnbhd: "Sdn Bhd (SSM)", company: "Registered business (SSM)", freelance: "Freelance" };
  const catName = (k) => (SUPPLY_CATS.find((x) => x[0] === k) || [k, k])[1];
  window.__drVend = { SUPPLY_CATS, PAY_TERMS, VTYPE, catName, MY_BANKS, termName: (t) => (PAY_TERMS.find((x) => x[0] === String(t)) || [t, t || "COD"])[1] };
  const ROLE_NAME = { staff: "Staff", head: "Department Head", admin: "Admin", super: "Super Admin", vendor: "Vendor / Supplier" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

  if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY || !window.supabase) {
    const msg = !window.supabase ? "The sign-in service could not be loaded on this network. Check your internet connection and reload. If it keeps happening, try Wi-Fi or another browser." : "Add the Supabase URL and anon key to config.js.";
    const draw = () => { const v = document.getElementById("view"); if (v) v.innerHTML = `<div class="card" style="max-width:460px;margin:40px auto;text-align:center"><h2>Can't load</h2><p class="small muted">${msg}</p><button class="btn gold" onclick="location.reload()">Reload</button></div>`; };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", draw); else draw();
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
  /* photos over 800 KB are made smaller first, so they upload quickly; anything that can't be read is sent as it is */
  async function shrinkPhoto(file) {
    if (!/^image\//.test(file.type || "") || file.size <= 800 * 1024) return file;
    try { const j = await imageToJpeg(file); return j.bytes.byteLength < file.size ? new File([j.bytes], (file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : file; } catch (_) { return file; }
  }
  /* upload with progress and cancel (the Supabase library has neither); gives up after 45 s without any movement */
  const STALL_MS = 45000;
  function sendFile(id, file, { onProgress, signal }) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest(); let t, done = false;
      const end = (f, v) => { if (done) return; done = true; clearTimeout(t); if (signal) signal.removeEventListener("abort", onAbort); f(v); };
      const fail = (code, m) => { end(reject, Object.assign(new Error(m || code), { code })); xhr.abort(); };
      const onAbort = () => fail("cancelled");
      const alive = () => { clearTimeout(t); if (!done) t = setTimeout(() => fail("timeout"), STALL_MS); };
      if (signal) { if (signal.aborted) return onAbort(); signal.addEventListener("abort", onAbort); }
      alive();
      sb.auth.getSession().then(({ data }) => {
        if (done) return;
        if (!data || !data.session) return fail("permission_denied", "Signed out");
        xhr.open("POST", `${CFG.SUPABASE_URL}/storage/v1/object/files/${id.split("/").map(encodeURIComponent).join("/")}`);
        xhr.setRequestHeader("apikey", CFG.SUPABASE_ANON_KEY); xhr.setRequestHeader("authorization", `Bearer ${data.session.access_token}`);
        xhr.setRequestHeader("x-upsert", "false"); xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
        xhr.upload.onprogress = (e) => { alive(); if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) return end(resolve);
          let j = {}; try { j = JSON.parse(xhr.responseText); } catch (_) {}
          const s = +j.statusCode || xhr.status;
          end(reject, Object.assign(new Error(j.message || j.error || `Error ${xhr.status}`), { code: s === 413 ? "too_large" : s === 401 || s === 403 ? "permission_denied" : "error" }));
        };
        xhr.onerror = () => fail("network");
        xhr.send(file);
      }).catch((e) => fail("network", e && e.message));
    });
  }
  const assets = {
    /* opts (all optional): folder, shrink, onProgress(percent), signal */
    async upload(file, opts) {
      if (window.__drReadOnly) throw Object.assign(new Error("This is a view-only preview."), { code: "readonly" });
      const folder = (opts && opts.folder) || uploadFolder();
      if (opts && opts.shrink) file = await shrinkPhoto(file);
      const ext = ((file.name || "").match(/\.[A-Za-z0-9]{1,6}$/) || [""])[0].toLowerCase();
      const id = `${folder}/${crypto.randomUUID()}${ext}`;
      if (opts) await sendFile(id, file, opts);
      else {
        const { error } = await sb.storage.from("files").upload(id, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (error) throw mkErr(error);
      }
      return { id, contentType: file.type || "application/octet-stream", sizeBytes: file.size, name: file.name };
    },
    async remove(id) {
      if (window.__drReadOnly) throw Object.assign(new Error("This is a view-only preview."), { code: "readonly" });
      const { error } = await sb.storage.from("files").remove([id]);
      if (error) throw mkErr(error);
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

  // Google does not allow signing in inside apps' built-in browsers (WhatsApp, Instagram, Facebook, TikTok…)
  const inApp = () => /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|TikTok|musical_ly|MicroMessenger|Telegram|Snapchat|; wv\)/i.test(navigator.userAgent || "");
  function inAppBox() {
    const url = location.origin + location.pathname, android = /Android/i.test(navigator.userAgent);
    return `<div class="banner bad"><div><b class="t">Open this page in ${android ? "Chrome" : "Safari"}</b><span class="small">You opened the link inside another app (e.g. WhatsApp or Instagram). Google sign-in doesn't work there. ${android ? "Tap the button below, or tap ⋮ (top right) → <b>Open in Chrome</b>." : "Tap ••• or the share icon → <b>Open in Safari</b>, or copy the link and paste it in Safari."}</span></div></div>
      <div class="row" style="gap:8px;flex-wrap:wrap">${android ? `<a class="btn gold" href="intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end">Open in Chrome</a>` : ""}<button class="btn" id="gCopy">Copy link</button></div>`;
  }
  function loginScreen(msg) {
    const g = showGate(`<h2>Sign in</h2>${inApp() ? inAppBox() : ""}
      <p class="small muted">Use your Google account (Gmail). New here? Sign in first, then fill in the short registration form. The owner approves every account before it can be used.</p>
      ${msg ? `<div class="banner bad"><div><span class="small">${esc(msg)}</span></div></div>` : ""}
      <button class="btn gold" id="gSignIn" style="display:flex;gap:10px;align-items:center;justify-content:center">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Continue with Google</button>`);
    g.querySelector("#gSignIn").onclick = signIn;
    const cp = g.querySelector("#gCopy"); if (cp) cp.onclick = async () => { const url = location.origin + location.pathname; try { await navigator.clipboard.writeText(url); gToast("Link copied — paste it in your browser."); } catch (_) { prompt("Copy this link:", url); } };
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
          <label class="fld full"><span>Business type <b class="req">*</b></span><select id="vType"><option value="enterprise">Enterprise (sole proprietor / partnership, SSM)</option><option value="sdnbhd">Sdn Bhd (company, SSM)</option><option value="freelance">Freelance / individual (no SSM)</option></select></label>
          <label class="fld full vco"><span>Business name (as registered with SSM) <b class="req">*</b></span><input id="vBiz" style="text-transform:uppercase"></label>
          <label class="fld vco"><span>SSM registration no. <b class="req">*</b></span><input id="vSsm" placeholder="e.g. 202601234567 or AS0522733-H"></label>
          <label class="fld ven"><span>SSM expiry date <b class="req">*</b></span><input id="vExp" type="date"></label>
          <label class="fld full vfr" style="display:none"><span>MyKad no. <b class="req">*</b></span><input id="vIc" inputmode="numeric" placeholder="e.g. 900101-11-1234"></label>
          <div class="fld full"><span>What do you supply? (choose all that apply) <b class="req">*</b></span><div id="vCats" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${SUPPLY_CATS.map(([k, l]) => `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;padding:6px 10px"><input type="checkbox" value="${k}" style="margin:0">${esc(l)}</label>`).join("")}</div><div id="vOther" style="display:none;margin-top:6px"><div id="vOtherList" style="display:flex;flex-direction:column;gap:6px"></div><button type="button" class="btn sm" id="vOtherAdd" style="margin-top:6px">+ Add another</button></div></div>
          <label class="fld full"><span>Business address <b class="req">*</b></span><input id="vAddr" placeholder="No., street, town, postcode"></label>
          <label class="fld"><span>Payment terms <b class="req">*</b></span><select id="vTerms">${PAY_TERMS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
          <label class="fld"><span>Contact email (optional)</span><input id="vEmail" type="email" placeholder="${esc(ME.email)}"></label>
          <label class="fld"><span>Bank <b class="req">*</b></span><select id="vBankSel"><option value="">Choose bank…</option>${MY_BANKS.map((b) => `<option>${esc(b)}</option>`).join("")}<option value="__other">Other (type the name)</option></select><input id="vBank" placeholder="Bank name" style="display:none;margin-top:6px"></label>
          <label class="fld"><span>Account no. <b class="req">*</b></span><input id="vAcc" inputmode="numeric"></label>
          <label class="fld full"><span>Bank QR (DuitNow) or bank statement header <b class="req">*</b></span><input id="vQr" type="file" accept="image/*,application/pdf"><span class="small" id="vQrSt" style="display:block;margin-top:4px"></span></label>
          <p class="tiny muted full">Orders and payment emails go to the contact email; if blank, to ${esc(ME.email)}. You'll upload your SSM certificate in the supplier portal after approval.</p></div></div>
        <label class="fld full"><span>Position or note for the owner (optional)</span><input id="rgNote" value="${esc(ME.note || "")}" placeholder="e.g. Kitchen Helper, referred by Chef Ali"></label>
      </div>
      <div id="rgErr" class="banner bad" style="display:none"><div><b class="t">Can't send yet</b><span class="small" id="rgErrT"></span></div></div>
      <div class="row" style="justify-content:space-between"><button class="btn ghost" id="rgOut">Sign out</button><button class="btn gold" id="rgSend">Send for approval</button></div>`);
    if (ME.requested_role) g.querySelector("#rgRole").value = ME.requested_role;
    const vd = ME.vendor || {}, $g = (q) => g.querySelector(q); let qrDoc = vd.bankDoc || null;
    $g("#vType").value = vd.type === "company" ? "sdnbhd" : vd.type || "enterprise"; $g("#vBiz").value = vd.bizName || ""; $g("#vSsm").value = vd.ssm || ""; $g("#vExp").value = vd.ssmExpiry || ""; $g("#vIc").value = vd.ic || ""; $g("#vAddr").value = vd.address || ""; $g("#vBank").value = vd.bank || ""; $g("#vAcc").value = vd.account || ""; $g("#vTerms").value = vd.terms || "COD"; $g("#vEmail").value = vd.email || "";
    g.querySelectorAll("#vCats input").forEach((c) => (c.checked = (vd.cats || []).includes(c.value)));
    const otherRow = (v) => { const d = document.createElement("div"); d.className = "row"; d.style.gap = "6px"; d.innerHTML = `<input class="vOtherIn" placeholder="e.g. Kuih-muih, roti canai beku" style="flex:1"><button type="button" class="btn sm ghost" aria-label="Remove">✕</button>`; d.querySelector("input").value = v || ""; d.querySelector("button").onclick = () => { d.remove(); if (!g.querySelector(".vOtherIn")) otherRow(""); }; $g("#vOtherList").appendChild(d); return d; };
    (vd.otherCats && vd.otherCats.length ? vd.otherCats : [""]).forEach(otherRow);
    $g("#vOtherAdd").onclick = () => otherRow("").querySelector("input").focus();
    const syncOther = () => { $g("#vOther").style.display = g.querySelector('#vCats input[value="O"]').checked ? "" : "none"; };
    g.querySelector('#vCats input[value="O"]').onchange = syncOther; syncOther();
    if (vd.bank) { if (MY_BANKS.includes(vd.bank)) $g("#vBankSel").value = vd.bank; else { $g("#vBankSel").value = "__other"; $g("#vBank").style.display = ""; } }
    $g("#vBankSel").onchange = () => { const o = $g("#vBankSel").value === "__other"; $g("#vBank").style.display = o ? "" : "none"; if (!o) $g("#vBank").value = ""; else $g("#vBank").focus(); };
    const showErr = (m) => { $g("#rgErr").style.display = m ? "" : "none"; $g("#rgErrT").textContent = m || ""; if (m) { gToast(m); $g("#rgErr").scrollIntoView({ block: "nearest" }); } };
    if (qrDoc) $g("#vQrSt").textContent = "Uploaded: " + (qrDoc.name || "file") + " (choose a file to replace)";
    const qrSt = (t, bad) => { const e = $g("#vQrSt"); e.textContent = t; e.style.color = bad ? "#c0392b" : ""; e.style.fontWeight = bad ? "600" : ""; };
    $g("#vQr").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; qrDoc = null; $g("#rgSend").disabled = true;
      if (f.size > 20 * 1024 * 1024) { e.target.value = ""; $g("#rgSend").disabled = false; return qrSt(`This file is ${(f.size / 1048576).toFixed(1)} MB. The limit is 20 MB — take a photo or screenshot of the QR / bank header instead.`, true); }
      qrSt("Uploading… please wait"); const ext = ((f.name || "").match(/\.[A-Za-z0-9]{1,6}$/) || [""])[0].toLowerCase(); const id = `reg/${AUTH.id}/${uuid()}${ext}`;
      try { const { error } = await sb.storage.from("files").upload(id, f, { contentType: f.type || "application/octet-stream" }); if (error) throw error;
        qrDoc = { id, name: f.name, type: f.type || "", at: new Date().toISOString() }; qrSt("✓ Uploaded: " + f.name); showErr(""); }
      catch (er) { qrSt("Upload failed: " + ((er && er.message) || "connection problem") + ". Try again, or use a photo.", true); }
      finally { $g("#rgSend").disabled = false; } };
    const syncV = () => { showErr(""); const isV = $g("#rgRole").value === "vendor", t = $g("#vType").value, co = t !== "freelance"; $g("#rgVendor").style.display = isV ? "" : "none"; g.querySelectorAll(".vco").forEach((x) => (x.style.display = co ? "" : "none")); g.querySelectorAll(".ven").forEach((x) => (x.style.display = t === "enterprise" ? "" : "none")); g.querySelectorAll(".vfr").forEach((x) => (x.style.display = co ? "none" : "")); $g("#rgNote").closest("label").querySelector("span").textContent = isV ? "Note for the owner (optional)" : "Position or note for the owner (optional)"; $g("#rgNote").placeholder = isV ? "e.g. supplying Dapur Rajawali since 2025, delivery days Mon–Sat" : "e.g. Kitchen Helper, referred by Chef Ali"; };
    $g("#rgRole").onchange = syncV; $g("#vType").onchange = syncV; syncV();
    g.querySelector("#rgOut").onclick = signOut;
    g.querySelector("#rgSend").onclick = async (ev) => {
      const name = g.querySelector("#rgName").value.trim(), phone = g.querySelector("#rgPhone").value.trim(), role = g.querySelector("#rgRole").value, note = g.querySelector("#rgNote").value.trim();
      if (!name || !phone || !role) return showErr("Fill in your name, phone and what you're registering as.");
      let vendor = null;
      if (role === "vendor") {
        const cats = [...g.querySelectorAll("#vCats input:checked")].map((c) => c.value);
        vendor = { type: $g("#vType").value, bizName: $g("#vBiz").value.trim().toUpperCase(), ssm: $g("#vSsm").value.trim().toUpperCase(), ssmExpiry: $g("#vExp").value, ic: $g("#vIc").value.trim(), cats, otherCats: cats.includes("O") ? [...g.querySelectorAll(".vOtherIn")].map((i) => i.value.trim()).filter(Boolean) : [], supplies: "", address: $g("#vAddr").value.trim(), terms: $g("#vTerms").value, email: $g("#vEmail").value.trim().toLowerCase(), bank: $g("#vBankSel").value === "__other" ? $g("#vBank").value.trim() : $g("#vBankSel").value, account: $g("#vAcc").value.trim(), bankDoc: qrDoc };
        if (vendor.type === "freelance") { vendor.bizName = vendor.bizName || name.toUpperCase(); vendor.ssm = ""; vendor.ssmExpiry = ""; } else vendor.ic = "";
        if (vendor.type !== "enterprise") vendor.ssmExpiry = "";
        if (vendor.type !== "freelance" && (!vendor.bizName || !vendor.ssm)) return showErr("Enter the business name and SSM registration number.");
        if (vendor.type === "enterprise" && !vendor.ssmExpiry) return showErr("Enter the SSM expiry date.");
        if (vendor.type === "enterprise" && vendor.ssmExpiry < new Date().toISOString().slice(0, 10)) return showErr("Your SSM registration has expired. Renew it first, then register.");
        if (vendor.type === "freelance" && vendor.ic.replace(/\D/g, "").length !== 12) return showErr("Enter your 12-digit MyKad number.");
        if (!cats.length) return showErr("Choose at least one thing you supply.");
        if (cats.includes("O") && !vendor.otherCats.length) return showErr("You ticked Lain-lain (other) — type what else you supply.");
        vendor.supplies = cats.filter((c) => c !== "O").map(catName).concat(vendor.otherCats).join(", ");
        if (!vendor.address) return showErr("Enter your business address.");
        if (vendor.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(vendor.email)) return showErr("Check the contact email.");
        if (!vendor.bank || !vendor.account) return showErr("Enter your bank and account number.");
        if (!qrDoc) return showErr($g("#vQrSt").textContent.startsWith("Uploading") ? "Wait for the bank QR upload to finish." : "Upload your bank QR or bank statement header (photo or PDF, up to 20 MB).");
      }
      ev.target.disabled = true;
      const { error } = await sb.rpc("submit_registration", { p_name: name, p_phone: phone, p_role: role, p_note: note, p_vendor: vendor });
      if (error) { ev.target.disabled = false; return showErr(error.message); }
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
    loadScript("vendor.js?v=" + Date.now()).then(() => window.__vendorStart && window.__vendorStart(sb, ME)).catch(() => gToast("Couldn't load the supplier portal. Reload the page."));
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
  function vendorBox(v) {
    const V = window.__drVend, exp = v.ssmExpiry, expired = exp && exp < new Date().toISOString().slice(0, 10);
    return `<div class="small" style="background:var(--sunk,#E9E7E1);color:var(--ink,#1A1813);border-radius:8px;padding:8px 10px;line-height:1.6"><b>${esc(V.VTYPE[v.type] || v.type || "")}</b>${v.bizName ? ` · ${esc(v.bizName)}` : ""}${v.ssm ? ` · SSM <b>${esc(v.ssm)}</b>` : ""}${exp ? ` · expires <b style="${expired ? "color:#c0392b" : ""}">${esc(exp)}${expired ? " (EXPIRED)" : ""}</b>` : ""}${v.ic ? ` · MyKad ${esc(v.ic)}` : ""}
      <br>Supplies: ${esc((v.cats || []).filter((c) => c !== "O").map(V.catName).concat(v.otherCats || []).join(", ") || v.supplies || "—")}${v.address ? `<br>Address: ${esc(v.address)}` : ""}<br>Payment terms: <b>${esc(V.termName(v.terms))}</b>${v.email ? ` · Email ${esc(v.email)}` : ""}${v.bank ? `<br>Bank: ${esc(v.bank)} ${esc(v.account || "")}` : ""}${v.bankDoc ? ` · <a href="#" data-open-file="${esc(v.bankDoc.id)}">View bank QR / header</a>` : ""}</div>`;
  }
  document.addEventListener("click", async (e) => { const a = e.target.closest && e.target.closest("[data-open-file]"); if (!a) return; e.preventDefault();
    const w = window.open("", "_blank"); const { data, error } = await sb.storage.from("files").createSignedUrl(a.dataset.openFile, 600); if (error || !data) { if (w) w.close(); return gToast("Couldn't open the file."); } if (w) w.location = data.signedUrl; else location.href = data.signedUrl; });
  window.__drVendorBox = vendorBox;
  /* approve / reject a vendor registration from the Vendors tab */
  window.__drVendorDecide = async function (id, status, note) {
    const { data: u } = await sb.from("members").select("*").eq("id", id).maybeSingle(); if (!u) throw new Error("User not found");
    const { error } = await sb.rpc("admin_set_member", { p_id: id, p_status: status, p_role: "vendor", p_app_uid: u.app_uid || "", p_note: note || "" }); if (error) throw error;
    const { data: u2 } = await sb.from("members").select("*").eq("id", id).maybeSingle(); const app = (u2 && u2.app_uid) || u.app_uid;
    if (status === "approved") {
      const { data: ex } = await sb.from("docs").select("data").eq("path", "vend/" + app).maybeSingle();
      const prof = Object.assign({ name: u.name, email: u.email, phone: u.phone, createdAt: new Date().toISOString() }, (ex && ex.data) || {}, u.vendor || {}, { loginEmail: u.email, active: true, approvedAt: new Date().toISOString() });
      if (!(u.vendor && u.vendor.email)) prof.email = u.email;
      await sb.from("docs").upsert({ path: "vend/" + app, parent: "vend", data: prof });
    } else await sb.rpc("doc_merge", { p_path: "vend/" + app, p_patch: { active: false } });
    window.__drLog(status === "approved" ? "Approved vendor" : "Rejected vendor registration", { about: app, aboutName: (u.vendor && u.vendor.bizName) || u.name || u.email, detail: note || undefined });
    const r = await sb.functions.invoke("send-mail", { body: { kind: "member_decision", id } }).catch((e) => ({ error: e }));
    return { emailed: !(r && r.error) };
  };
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
        ${u.vendor ? vendorBox(u.vendor) : ""}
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
      const prof = Object.assign({ name: u.name, email: u.email, phone: u.phone, createdAt: new Date().toISOString() }, (ex && ex.data) || {}, v, { loginEmail: u.email, active: true, approvedAt: new Date().toISOString() }); if (!v.email) prof.email = u.email;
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

/* ================= V23: payment receipt upload: progress, cancel, remove, retry (and keeps what you typed) ================= */
function keepModalInputs(){document.querySelectorAll('#modal input[id^="f_"],#modal textarea[id^="f_"],#modal select[id^="f_"]').forEach(i=>{if(i.type==="file")return;S.f[i.id]=i.type==="checkbox"?i.checked:i.value})}
const RCPT_MAX=20*1024*1024;
/* S.rcpt: the upload in progress, or the last one that failed: {u,id,file,pct,saving,ctl,err} */
const rcptBusy=()=>!!(S.rcpt&&!S.rcpt.err);
const rcptHere=()=>S.rcpt&&S.rcpt.u===S.openStaff&&S.rcpt.id===S.openPid?S.rcpt:null;
const rcptText=r=>r.saving?"Saving…":r.pct>=100?"Finishing…":r.pct>0?`Uploading ${r.pct}%`:"Preparing file…";
function rcptDraw(){if(modalRender&&modalRender.fn===paySheet){keepModalInputs();drawModal()}}
function rcptTick(){const r=rcptHere(),t=document.getElementById("rcptPct"),b=document.getElementById("rcptBar");if(r&&t)t.textContent=rcptText(r);if(r&&b)b.value=r.pct}
function rcptErr(e){const m=String(e&&e.message||"");
 if(navigator.onLine===false||(e&&e.code==="network"))return"The connection dropped. Check your internet, then try again.";
 if(e&&e.code==="timeout")return"The upload stopped moving, so it was cancelled. Check your internet, then try again.";
 if(e&&(e.code==="too_large"||/maximum allowed size|too large/i.test(m)))return"This file is over 20 MB. Use a smaller PDF, or a photo or screenshot of the receipt.";
 if(e&&e.code==="permission_denied"||/jwt|unauthorized|row-level/i.test(m))return"Your sign-in has expired or doesn't allow this. Reload the page, sign in and try again.";
 return"The receipt wasn't uploaded"+(m?`: ${m}`:". Try again.")}
const rcptLimit=(p,ms)=>{let t;return Promise.race([p,new Promise((_,rej)=>{t=setTimeout(()=>rej(Object.assign(new Error("timeout"),{code:"timeout"})),ms)})]).finally(()=>clearTimeout(t))};
async function rcptUpload(u,id,f){if(rcptBusy())return toast("Another receipt is still uploading.");
 const r=S.rcpt={u,id,file:f,pct:0,ctl:new AbortController()};delete S.f.rcptAsk;rcptDraw();
 try{if(f.size>RCPT_MAX&&!/^image\//.test(f.type))throw Object.assign(new Error(""),{code:"too_large"});
  const assets=await claude.use("assets");const up=await assets.upload(f,{folder:u,shrink:true,signal:r.ctl.signal,onProgress:p=>{r.pct=p;rcptTick()}});
  if(r.ctl.signal.aborted){assets.remove(up.id).catch(()=>{});return}
  r.saving=true;rcptDraw();const receipt={id:up.id,name:up.name||f.name,type:up.contentType,size:up.sizeBytes,at:new Date().toISOString()};
  await rcptLimit(S.db.doc(`hr/${u}/pay/${id}`).update({receipt}),30000);const d=(S.payDocs[u]||{})[id];if(d)d.receipt=receipt;S.rcpt=null;toast("Receipt uploaded")}
 catch(err){if(r.ctl.signal.aborted)return;r.err=rcptErr(err);toast("Receipt not uploaded")}
 finally{if(S.rcpt===r&&!r.err)S.rcpt=null;rcptDraw()}}
document.addEventListener("change",e=>{const t=e.target;if(!t||t.type!=="file"||!t.closest||!t.closest("#modal"))return;keepModalInputs();if(t.id!=="receiptFile")return;
 e.stopImmediatePropagation();const f=t.files&&t.files[0];if(f)rcptUpload(S.openStaff,S.openPid,f)},true);
ACT.rcptCancel=()=>{const r=S.rcpt;if(!r||r.err||r.saving)return;r.ctl.abort();S.rcpt=null;toast("Upload cancelled");rcptDraw()};
ACT.rcptRetry=()=>{const r=rcptHere();if(r&&r.err){S.rcpt=null;rcptUpload(r.u,r.id,r.file)}};
ACT.rcptRemoveAsk=()=>{keepModalInputs();S.f.rcptAsk=1;drawModal()};
ACT.rcptRemoveNo=()=>{keepModalInputs();delete S.f.rcptAsk;drawModal()};
/* only before the payment is marked paid: after that the receipt has been emailed and is part of the record */
ACT.rcptRemove=async()=>{const u=S.openStaff,id=S.openPid,ref=S.db.doc(`hr/${u}/pay/${id}`);if(S.busy||rcptBusy())return;keepModalInputs();S.busy=true;drawModal();
 try{const s=await rcptLimit(ref.get(),30000),cur=s.exists?s.data():null;if(!cur||payStage(cur).k!=="topay"){if(cur)S.payDocs[u]={...S.payDocs[u],[id]:{id,...cur}};toast("This payment has changed, so the receipt was not removed.");return}
  await rcptLimit(ref.update({receipt:null}),30000);const d=(S.payDocs[u]||{})[id];if(d)d.receipt=null;if(rcptHere())S.rcpt=null;toast("Receipt removed. Upload the correct file.");
  if(cur.receipt&&cur.receipt.id){const assets=await claude.use("assets");assets.remove(cur.receipt.id).catch(()=>{})}}
 catch(e){toast("Couldn't remove the receipt. Check your connection and try again.")}
 finally{S.busy=false;delete S.f.rcptAsk;rcptDraw()}};
const _markPaidV23=ACT.markPaid;
ACT.markPaid=()=>rcptBusy()?toast("Wait for the receipt upload to finish, or cancel it."):_markPaidV23();
const _paySheetV23=paySheet;
paySheet=function(){let h=_paySheetV23();const doc=(S.payDocs[S.openStaff]||{})[S.openPid];const r=rcptHere(),busy=r&&!r.err,topay=payStage(doc).k==="topay",has=!!(doc&&doc.receipt);
 h=h.replace(/<label class="btn sm"[^>]*>[^<]*<input type="file" id="receiptFile"[^>]*><\/label>/,label=>{
  if(busy)return`<div class="row"><span class="small" id="rcptPct" role="status">${rcptText(r)}</span><progress id="rcptBar" max="100" value="${r.pct}" aria-label="Receipt upload" style="flex:1;min-width:120px;accent-color:#9A6B0E"></progress>${r.saving?"":`<button class="btn sm danger" data-act="rcptCancel">Cancel upload</button>`}</div><p class="tiny muted">${esc(r.file.name)}</p>`;
  const err=r?`<div class="banner bad"><div style="flex:1"><b class="t">Receipt not uploaded</b><span class="small">${esc(r.err)}${has?" The earlier receipt is still attached.":""}</span></div><button class="btn sm" data-act="rcptRetry">Try again</button></div>`:"";
  if(topay&&has&&S.f.rcptAsk)return`${err}<div class="banner bad"><div style="flex:1"><b class="t">Remove this receipt?</b><span class="small">The file is deleted and can't be brought back. You can upload the correct one straight after.</span></div><div class="row"><button class="btn sm danger" data-act="rcptRemove" ${S.busy?"disabled":""}>Yes, remove</button><button class="btn sm" data-act="rcptRemoveNo" ${S.busy?"disabled":""}>Keep it</button></div></div>`;
  return err+label});
 /* ✕ beside the file name */
 if(topay&&has&&!busy&&!S.f.rcptAsk)h=h.replace(/(<span class="chip ok">Receipt uploaded<\/span><button [^>]*>[^<]*<\/button>)/,(m)=>`${m}<button type="button" class="btn sm danger" data-act="rcptRemoveAsk" aria-label="Remove receipt" title="Remove receipt" ${S.busy?"disabled":""}>✕</button>`);
 return busy?h.replace('data-act="markPaid"','data-act="markPaid" disabled'):h};

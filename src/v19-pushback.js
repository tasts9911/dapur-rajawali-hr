/* ================= V19: send a payment back to draft at any stage before "Paid"; paid ones reopen by an admin only, with a reason ================= */
function payHistory(doc){const h=(doc&&doc.history)||[];if(!h.length)return"";
 return`<div class="card" style="background:var(--sunk);gap:4px"><h3>History</h3>${h.slice().reverse().map(x=>`<div class="small"><b>${esc(x.action)}</b> · ${fmtDT(x.at)} · ${esc(x.by||"")}${x.note?` — “${esc(x.note)}”`:""}${x.net!=null?` · was ${RM(x.net)}`:""}</div>`).join("")}</div>`}
const _paySheetV19=paySheet;
paySheet=function(){let h=_paySheetV19();const u=S.openStaff,id=S.openPid;const doc=(S.payDocs[u]||{})[id];if(!doc)return h;const st=payStage(doc);
 let box="";
 if(st.k==="rejected")box=`<div class="banner info"><div><b class="t">Back in draft</b><span class="small">The figures above are worked out again from the latest attendance, leave and adjustments. Fix anything, check the payslip, then <b>Resubmit for approval</b>.</span></div></div>`;
 else if(["head","super","topay"].includes(st.k))box=`<div class="card" style="background:var(--sunk);gap:8px"><h3>Send back to draft</h3><p class="small muted">Stops the approval${st.k==="topay"?" (it's approved but not paid yet)":""} so you can correct attendance or adjustments and recalculate. It then goes through approval again.</p>
  <div class="form one">${inp("f_pbNote","Reason (optional)","",{ph:"e.g. wrong clock-out on 12 Nov"})}</div><div><button class="btn" data-act="payPushBack">Send back to draft</button></div></div>`;
 else if(st.k==="paid")box=`<div class="card" style="background:var(--sunk);gap:8px"><h3>Closed</h3><p class="small muted">This payment is paid and its payslip was sent, so it's locked. Only an admin can reopen it, and a reason is required. The old figures, receipt and payment date are kept in the history.</p>
  ${S.f.reopenAsk?`<div class="form one">${inp("f_reopenWhy","Reason for reopening (required)","",{ph:"e.g. overpaid RM50, correcting the record"})}</div><div class="row"><button class="btn danger" data-act="payReopen">Reopen this payment</button><button class="btn ghost" data-act="payReopenCancel">Cancel</button></div>`:`<div><button class="btn" data-act="payReopenAsk">Reopen (admin only)</button></div>`}</div>`;
 return h+box+payHistory(doc)};
const whoAmI=()=>(S.me&&(S.me.email||S.me.name))||"admin";
ACT.payPushBack=async()=>{const u=S.openStaff,id=S.openPid;const doc=(S.payDocs[u]||{})[id];if(!doc||doc.status==="paid")return;const note=String(g("f_pbNote","")).trim();const from=payStage(doc).t;
 const p=clone(doc);const i=(p.steps||[]).findIndex(x=>x.status==="pending");if(i>=0)p.steps[i]={...p.steps[i],status:"rejected",at:new Date().toISOString(),note:note||"Sent back to draft",by:"super"};
 p.status="rejected";p.history=[...(p.history||[]),{action:`Sent back to draft (was: ${from})`,at:new Date().toISOString(),by:whoAmI(),note,net:p.calc?p.calc.net:null}];
 S.busy=true;try{await S.db.doc(`hr/${u}/pay/${id}`).set(p);S.payDocs[u][id]=p;const hs=(doc.steps||[]).find(x=>x.type==="head"&&x.who);if(hs){try{await S.db.doc(`hr/${hs.who}/inbox/${u}__${id}`).delete()}catch(e){}}S.f={draftAdj:p.adjustments||[]};toast("Back in draft. Make your changes, then resubmit.")}catch(e){toast(writeErr(e))}finally{S.busy=false;openModal(paySheet);render()}};
ACT.payReopenAsk=()=>{S.f.reopenAsk=1;openModal(paySheet)};
ACT.payReopenCancel=()=>{delete S.f.reopenAsk;openModal(paySheet)};
ACT.payReopen=async()=>{if(S.mode!=="admin"||!S.isOwner)return toast("Only an admin can reopen a paid payment.");const u=S.openStaff,id=S.openPid;const doc=(S.payDocs[u]||{})[id];if(!doc||doc.status!=="paid")return;
 const why=String(g("f_reopenWhy","")).trim();if(why.length<5)return toast("Write the reason for reopening.");
 const p=clone(doc);p.history=[...(p.history||[]),{action:"Reopened after payment",at:new Date().toISOString(),by:whoAmI(),note:why,net:p.calc?p.calc.net:null,paidAt:p.paidAt||null,paidRef:p.paidRef||"",receipt:p.receipt||null}];
 p.status="rejected";p.reopened=true;p.finalised=false;delete p.paidAt;delete p.paidRef;if(p.receipt){p.prevReceipts=[...(p.prevReceipts||[]),p.receipt];delete p.receipt}
 S.busy=true;try{await S.db.doc(`hr/${u}/pay/${id}`).set(p);S.payDocs[u][id]=p;S.f={draftAdj:p.adjustments||[]};toast("Reopened. It's back in draft and must be approved and paid again.")}catch(e){toast(writeErr(e))}finally{S.busy=false;openModal(paySheet);render()}};

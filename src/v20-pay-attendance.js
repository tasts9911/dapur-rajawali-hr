/* ================= V20: fix attendance straight from the pay sheet (draft / returned only) ================= */
const _paySheetV20=paySheet;
paySheet=function(){let h=_paySheetV20();const u=S.openStaff,id=S.openPid;const doc=(S.payDocs[u]||{})[id];const st=payStage(doc);const editable=!doc||doc.status==="rejected";const[from,to]=id.split("_");
 let box;
 if(!editable){if(st.k==="paid")return h;box=`<div class="banner info"><div><b class="t">Need to fix a date or clock time?</b><span class="small">Use <b>Send back to draft</b> below first. Attendance can then be edited here and the pay recalculates.</span></div></div>`}
 else{const c=computePeriod(u,from,to,(doc&&doc.adjustments)||S.f.draftAdj||[]);const rows=(c.days||[]).filter(x=>x.st==="worked"||x.in||x.missing);
  const months=[...new Set(dateRange(from,to).map(d=>d.slice(0,7)))];
  box=`<div class="card" style="background:var(--sunk);gap:6px"><h3>Attendance in this period</h3><p class="small muted">Wrong date or time? Edit the day here; the pay is worked out again when you come back. To move a shift to another date, remove the wrong day and add the right one.</p>
  <div class="tw"><table class="t"><thead><tr><th>Day</th><th>In</th><th>Out</th><th class="r">Hours</th><th></th></tr></thead><tbody>
  ${rows.length?rows.map(x=>`<tr><td>${fmtD(x.d)}${x.missing?' <span class="chip bad">no clock-out</span>':""}</td><td class="num">${x.in?fmtT(x.in):"—"}</td><td class="num">${x.out?fmtT(x.out):"—"}</td><td class="r num">${hrsFmt(x.h||0)}</td><td class="r"><button class="btn sm" data-act="payEditDay" data-d="${x.d}">Edit</button></td></tr>`).join(""):`<tr><td colspan="5"><div class="empty">No attendance in this period.</div></td></tr>`}
  </tbody></table></div>
  <div class="row" style="gap:6px;flex-wrap:wrap">${months.map(m=>`<button class="btn sm ghost" data-act="payOpenAtt" data-m="${m}">Add or change days in ${monthName(m)}</button>`).join("")}</div></div>`}
 const i=h.indexOf('<div class="card" style="background:var(--sunk)"><h3>Adjustments</h3>');return i>0?h.slice(0,i)+box+h.slice(i):h.replace('<div class="row" style="gap:10px"><button class="btn gold" data-act="psView"',box+'<div class="row" style="gap:10px"><button class="btn gold" data-act="psView"')};
function goAttFromPay(m){S.payReturn={u:S.openStaff,id:S.openPid,adj:S.f.draftAdj};S.attMonth=m;try{syncAttSubs()}catch(e){}}
ACT.payEditDay=el=>{const d=el.dataset.d;goAttFromPay(d.slice(0,7));S.f={};ACT.editDay({dataset:{d:d.slice(8)}})};
ACT.payOpenAtt=el=>{goAttFromPay(el.dataset.m);S.f={};openModal(attSheet)};
ACT.backToPay=()=>{const r=S.payReturn;S.payReturn=null;if(!r)return closeModal();S.openStaff=r.u;S.openPid=r.id;S.f=r.adj?{draftAdj:r.adj}:{};openModal(paySheet)};
const _attSheetV20=attSheet;
attSheet=function(){const h=_attSheetV20();if(!S.payReturn||S.payReturn.u!==S.openStaff)return h;return`<div class="row" style="margin-bottom:6px"><button class="btn gold sm" data-act="backToPay">← Back to pay sheet</button><span class="small muted">Changes here update the pay when you go back.</span></div>`+h};

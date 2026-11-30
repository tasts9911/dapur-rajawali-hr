/* ================= V21: change a draft payment's period (e.g. combine 28–30 Nov into the November pay) ================= */
const replacedIds=u=>new Set(Object.values(S.payDocs[u]||{}).flatMap(d=>(d&&d.replaces)||[]));
const _duePeriodsV21=duePeriods;
duePeriods=function(u){const rep=replacedIds(u);return _duePeriodsV21(u).filter(p=>!rep.has(p.id))};
const _payStageV21=payStage;
payStage=function(p){const s=_payStageV21(p);return p&&p.status==="rejected"&&p.draftOnly?{k:"rejected",t:"Draft",c:"warn"}:s};
const _paySheetV21=paySheet;
paySheet=function(){let h=_paySheetV21();const u=S.openStaff,id=S.openPid;const doc=(S.payDocs[u]||{})[id];const editable=!doc||doc.status==="rejected";if(!editable)return h;const[from,to]=id.split("_");
 const box=`<div class="card" style="background:var(--sunk);gap:8px"><h3>Pay period</h3><p class="small muted">Normally ${CUT()+1}th to ${CUT()}th. You can stretch or shorten this payment, for example to include days up to the end of the month. Days moved in here are left out of the next period automatically.</p>
 <div class="form">${inp("f_ppFrom","From",S.f.f_ppFrom||from,{type:"date"})}${inp("f_ppTo","To",S.f.f_ppTo||to,{type:"date"})}</div><div><button class="btn" data-act="payChangePeriod">Change period</button></div></div>`;
 const i=h.indexOf('<div class="card" style="background:var(--sunk);gap:6px"><h3>Attendance in this period</h3>');return i>0?h.slice(0,i)+box+h.slice(i):h+box};
ACT.payChangePeriod=async()=>{const u=S.openStaff,id=S.openPid;const old=(S.payDocs[u]||{})[id];if(old&&old.status!=="rejected")return toast("Send it back to draft first.");
 const f=String(g("f_ppFrom","")),t=String(g("f_ppTo",""));if(!f||!t||t<f)return toast("Check the dates: 'To' must be on or after 'From'.");
 const hr=S.hr[u]||{};const cs=(hr.contract||{}).start,ce=(hr.contract||{}).end;if(cs&&f<cs)return toast(`The contract starts on ${fmtD(cs)}.`);if(ce&&t>ce)return toast(`The contract ends on ${fmtD(ce)}.`);if(t>todayStr())return toast("The period can't end in the future.");
 const nid=`${f}_${t}`;if(nid===id)return toast("That's the same period.");
 const clash=Object.entries(S.payDocs[u]||{}).find(([k,d])=>k!==id&&d&&d.status!=="rejected"&&d.from<=t&&d.to>=f&&d.status==="paid");if(clash)return toast(`Those dates overlap a paid payment (${clash[1].label||clash[0]}).`);
 if((S.payDocs[u]||{})[nid])return toast("A payment for exactly those dates already exists.");
 const adj=(old&&old.adjustments)||S.f.draftAdj||[];const label=periodLabel(f,t,freqOf(hr));
 const nd={...(old?clone(old):{}),from:f,to:t,label,freq:freqOf(hr),status:"rejected",draftOnly:!old||!!old.draftOnly,steps:[],adjustments:adj,replaces:[...new Set([...((old&&old.replaces)||[]),id])],
  history:[...((old&&old.history)||[]),{action:`Period changed: ${periodLabel(...id.split("_"),freqOf(hr))} → ${label}`,at:new Date().toISOString(),by:(S.me&&(S.me.email||S.me.name))||"admin"}]};delete nd.calc;
 S.busy=true;try{await S.db.doc(`hr/${u}/pay/${nid}`).set(nd);S.payDocs[u]={...(S.payDocs[u]||{}),[nid]:nd};if(old){await S.db.doc(`hr/${u}/pay/${id}`).delete();delete S.payDocs[u][id]}
  S.openPid=nid;S.f={};toast(`Period is now ${label}. Check the payslip, then send for approval.`)}catch(e){toast(writeErr(e))}finally{S.busy=false;openModal(paySheet);render()}};
const _submitPayV21=submitPay;
submitPay=async function(u,period,adj){const old=(S.payDocs[u]||{})[period.id];await _submitPayV21(u,period,adj);if(old&&old.replaces&&old.replaces.length){try{await S.db.doc(`hr/${u}/pay/${period.id}`).update({replaces:old.replaces})}catch(e){}}};

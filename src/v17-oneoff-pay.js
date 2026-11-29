/* ================= V17: "One-off" pay basis (Marketing / Operation Manager) =================
   No daily or monthly rate. The owner decides one payment per month; it is entered on the pay sheet
   or in Pay now, approved, paid with proof and recorded with a payslip like everyone else. */
if(!PAY_FREQS.includes("One-off"))PAY_FREQS.push("One-off");
const isOneOff=hr=>!!(hr&&hr.basis==="One-off");
const _freqOfV17=freqOf;
freqOf=function(hr){return isOneOff(hr)?"Monthly":_freqOfV17(hr)};
const _rateWordsV17=rateWords;
rateWords=function(hr){return isOneOff(hr)?["Bayaran sekali (one-off) sebulan; amaun ditentukan oleh Syarikat","One-off payment per month; amount set by the Company"]:_rateWordsV17(hr)};
const _rateTextV17=rateText;
rateText=function(hr){return isOneOff(hr)?"One-off payment (amount set by owner)":_rateTextV17(hr)};
const _phValuesV17=phValues;
phValues=function(sf,hr,s){const v=_phValuesV17(sf,hr,s);if(isOneOff(hr)){
 v.PAYSTMT_BM="Bayaran dibuat ke akaun bank Kontraktor, biasanya pada hari terakhir bulan berkenaan atau pada tarikh lain yang ditetapkan oleh Syarikat.";
 v.PAYSTMT_EN="Payment is made into the Contractor's bank account, usually on the last day of the month or on another date set by the Company.";
 v.RATE_BM="Bayaran sekali (one-off); amaun ditentukan oleh Syarikat";v.RATE_EN="One-off payment; amount set by the Company"}return v};
const _readTermsV17=readTerms;
readTerms=function(){const t=_readTermsV17();if(t.basis==="One-off"){t.rate=0;t.monthly=""}return t};
/* one-off amount travels as an adjustment flagged oneoff; pay = that amount */
const oneOffOf=adj=>(adj||[]).find(a=>a&&a.oneoff);
const _computePeriodV17=computePeriod;
computePeriod=function(u,from,to,adj){const hr=S.hr[u];if(!isOneOff(hr))return _computePeriodV17(u,from,to,adj);
 const oo=oneOffOf(adj);const rest=(adj||[]).filter(a=>!a.oneoff);S.hr[u]={...hr,rate:0,monthly:""};let c;try{c=_computePeriodV17(u,from,to,rest)}finally{S.hr[u]=hr}
 const amt=oo?r2(+oo.amount||0):0;
 Object.assign(c,{basis:"One-off",freq:"Monthly",rate:0,dayRate:0,hourlyEq:0,ot:0,otPay:0,base:amt,oneOff:amt,oneOffNote:oo&&oo.note||"",
  baseLabel:oo?`One-off payment${oo.note?" · "+oo.note:""}`:"One-off payment: not set yet",gross:r2(c.gross-c.otPay+amt),net:r2(c.net-c.otPay+amt)});
 c.days&&c.days.forEach(x=>{x.amt=0;x.otAmt=0});return c};
const _detailHTMLV17=detailHTML;
detailHTML=function(c){return c&&c.basis==="One-off"?`<div style="font-size:11px;color:#8a8170;margin-top:10px">Bayaran sekali — amaun ditentukan oleh Syarikat. Kehadiran: ${c.worked} hari, ${hrsFmt(c.hours)} jam (untuk rekod sahaja). / One-off payment — amount set by the Company. Attendance: ${c.worked} days, ${hrsFmt(c.hours)} hours (record only).</div>`:_detailHTMLV17(c)};
/* periods: the latest ended monthly cycle, even with no attendance; hidden once something was paid for it */
const _duePeriodsV17=duePeriods;
duePeriods=function(u){const hr=S.hr[u];if(!isOneOff(hr))return _duePeriodsV17(u);if(!hr.contract||hr.status==="rejected")return[];
 const t=todayStr(),start=hr.contract.start||t,end=hr.contract.end||"9999-12-31";const out=[];let m=addMonths(start.slice(0,7),+start.slice(8)>CUT()?1:0);
 for(let i=0;i<60;i++){const pe=`${m}-${pad(CUT())}`,ps=`${addMonths(m,-1)}-${pad(CUT()+1)}`;if(ps>end||pe>=t)break;const from=ps<start?start:ps,to=pe>end?end:pe;out.push({id:`${from}_${to}`,from,to,freq:"Monthly",label:periodLabel(from,to,"Monthly")});m=addMonths(m,1)}
 return out.slice(-1)};
const _payRowsV17=payRows;
payRows=function(){const base=_payRowsV15();return base.filter(r=>{const hr=S.hr[r.u];if(!isOneOff(hr))return r.doc||r.c.worked>0;if(r.doc)return true;
 return!Object.values(S.payDocs[r.u]||{}).some(d=>d.status!=="rejected"&&d.from<=r.to&&d.to>=r.from)})};
/* amount box on the pay sheet and in Pay now */
function oneOffBox(ctx,adj,editable){const oo=oneOffOf(adj);if(!editable)return"";
 return`<div class="card" style="background:var(--gold-soft,#F4E7C6);gap:8px"><h3>One-off payment</h3><p class="small">No daily or monthly rate for this position. Enter what you're paying for this period; it's recorded with a payslip like everyone else.</p>
 <div class="form">${inp("f_ooAmt","Amount (RM)",oo?String(oo.amount):"",{type:"number",attrs:'step="0.01" min="0"'})}${inp("f_ooNote","What it's for (optional)",oo?oo.note||"":"",{ph:"e.g. November marketing work"})}</div>
 <div class="row"><button class="btn sm gold" data-act="ooSet" data-ctx="${ctx}">${oo?"Update amount":"Set amount"}</button>${oo?`<span class="small">Set: <b>${RM(oo.amount)}</b></span>`:""}</div></div>`}
function ooApply(list,amt,note,label){const rest=(list||[]).filter(a=>!a.oneoff);return amt>0?[{label:`One-off payment${note?" · "+note:""}`,amount:r2(amt),note,oneoff:true},...rest]:rest}
ACT.ooSet=el=>{const amt=Math.abs(+g("f_ooAmt",0));const note=String(g("f_ooNote","")).trim();
 if(el.dataset.ctx==="pn"){S.f.pnAdj=ooApply(S.f.pnAdj,amt,note);delete S.f.f_ooAmt;delete S.f.f_ooNote;openModal(payNowSheet)}
 else{const doc=(S.payDocs[S.openStaff]||{})[S.openPid];const adj=ooApply((doc&&doc.adjustments)||S.f.draftAdj||[],amt,note);if(doc)doc.adjustments=adj;S.f={draftAdj:adj};openModal(paySheet)}
 toast(amt>0?`One-off payment set: ${RM(amt)}`:"One-off payment cleared")};
const _paySheetV17=paySheet;
paySheet=function(){let h=_paySheetV17();const u=S.openStaff;if(!isOneOff(S.hr[u]))return h;const doc=(S.payDocs[u]||{})[S.openPid];const editable=!doc||doc.status==="rejected";
 const adj=(doc&&doc.adjustments)||S.f.draftAdj||[];const box=oneOffBox("ps",adj,editable);const i=h.indexOf('<div class="card" style="background:var(--sunk)"><h3>Adjustments</h3>');
 h=i>0?h.slice(0,i)+box+h.slice(i):h.replace('<div class="paper-wrap">',box+'<div class="paper-wrap">');
 return h.replace(/<div class="row"( style="gap:18px")?>\s*<label class="check"><input type="checkbox" id="f_pspolOffset"[\s\S]*?<\/div>/,"")};
const _payNowSheetV17=payNowSheet;
payNowSheet=function(){let h=_payNowSheetV17();const u=S.payNowU;if(!u||!isOneOff(S.hr[u]))return h;
 h=h.replace(/<span class="v num">[^<]*<\/span><span class="l">Daily rate<\/span>/,'<span class="v num">One-off</span><span class="l">Payment type</span>').replace(/<span class="l">Days to pay<\/span>/,'<span class="l">Days attended</span>');
 h=h.replace(/<div class="row"( style="gap:18px")?>\s*<label class="check"><input type="checkbox" id="f_pnpolOffset"[\s\S]*?<\/div>/,"");
 const i=h.indexOf('<div class="card" style="background:var(--sunk);gap:8px"><h3>Adjustments</h3>');return i>0?h.slice(0,i)+oneOffBox("pn",S.f.pnAdj,true)+h.slice(i):h};

/* keep the public position list (used by the staff registration form) in step with the masters */
setInterval(()=>{try{if(S.mode==="admin"&&S.cfg&&S.settingsLoaded)mirrorPositions(S.cfg).catch(()=>{})}catch(e){}},20000);

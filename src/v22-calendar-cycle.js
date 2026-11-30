/* ================= V22: calendar-month pay cycle (1st – last day), paid on the last day ================= */
(function(){const c=PAY_CYCLES.find(x=>x[0]==="calend");if(c){c[1]="Calendar month (1st – last day), paid on the last day of the month";
 c[2]="bagi setiap bulan kalendar (1hb hingga hari terakhir bulan), pada hari terakhir bulan tersebut (jika jatuh pada hari cuti umum atau hari Ahad, bayaran dibuat pada hari bekerja sebelumnya)";
 c[3]="for each calendar month (1st to the last day of the month), on the last day of that month (if it falls on a public holiday or a Sunday, payment is made on the working day before)"}})();
const isCal=()=>payCycle()[0]==="calend";
function calPeriods(u,needAtt){const hr=S.hr[u];if(!hr||!hr.contract||hr.status==="rejected")return[];const t=todayStr();const days=attDays(u);
 const start=[hr.contract.start,`${addMonths(ymOf(new Date()),-2)}-01`].sort().at(-1);const cend=hr.contract.end||"9999-12-31";const out=[];let m=start.slice(0,7);
 for(let i=0;i<6;i++){const first=`${m}-01`,last=`${m}-${pad(dim(m))}`;if(first>cend||last>t&&payDateFor(last)>t)break;const from=first<start?start:first,to=last>cend?cend:last;
  const has=!needAtt||Object.keys(days).some(d=>d>=from&&d<=to&&days[d].in);if(has)out.push({id:`${from}_${to}`,from,to,freq:"Monthly",label:periodLabel(from,to,"Monthly")});m=addMonths(m,1)}return out}
const _duePeriodsV22=duePeriods;
duePeriods=function(u){const hr=S.hr[u];if(!hr||!isCal()||freqOf(hr)!=="Monthly")return _duePeriodsV22(u);const rep=replacedIds(u);
 const list=isOneOff(hr)?calPeriods(u,false).slice(-1):calPeriods(u,hr.basis!=="Monthly");return list.filter(p=>!rep.has(p.id))};
/* a due period with no payment yet is hidden when a non-"Pay now" payment already covers those dates (e.g. after changing the cycle) */
const _payRowsV22=payRows;
payRows=function(){return _payRowsV22().filter(r=>{if(r.doc)return true;return!Object.entries(S.payDocs[r.u]||{}).some(([k,d])=>k!==r.id&&d&&!d.adhoc&&d.from<=r.to&&d.to>=r.from)})};
const _phValuesV22=phValues;
phValues=function(sf,hr,s){const v=_phValuesV22(sf,hr,s);if(isCal()&&freqOf(hr)==="Monthly"&&!isOneOff(hr)){
 v.PAYSTMT_BM="Bayaran dibuat pada **hari terakhir setiap bulan** ke akaun bank Kontraktor, bagi hari bekerja dari 1hb hingga hari terakhir bulan tersebut. Jika hari terakhir bulan jatuh pada hari cuti umum atau hari Ahad, bayaran dibuat pada hari bekerja sebelumnya. Setiap bayaran disertakan penyata bayaran yang menyenaraikan setiap hari bekerja dan amaunnya.";
 v.PAYSTMT_EN="Payment is made on the **last day of every month** into the Contractor's bank account, for days worked from the 1st to the last day of that month. If the last day falls on a public holiday or a Sunday, payment is made on the working day before. Each payment comes with a payment statement listing each day worked and its amount."}return v};
const _paySheetV22=paySheet;
paySheet=function(){const h=_paySheetV22();return isCal()?h.replace(/Normally \d+th to \d+th\./,"Normally the 1st to the last day of the month."):h};

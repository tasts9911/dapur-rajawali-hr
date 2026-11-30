/* ================= V18: full-size payslip view from the pay sheet; click any document to enlarge ================= */
async function slipViewer(u,c,doc,id){S.viewBack=modalRender;const sf=S.self[u]||{};const paid=doc&&doc.status==="paid";const name=`${paid?"":"DRAFT_"}Payslip_${id}_${slugName(sf.fullName||"")}.pdf`;
 openModal(()=>`<div class="row between"><div><h2>${paid?"Payslip":"Draft payslip"}</h2><p class="small muted">${esc(nameOf(u))} · ${esc(c.label)} · Net ${RM(c.net)}${paid?"":" · not paid yet"}</p></div><button class="btn ghost" data-act="viewBack" aria-label="Back">✕</button></div><div id="fileBox" class="empty">Preparing…</div><div class="row"><button class="btn" data-act="viewBack">Back</button>${S.dl?`<button class="btn" data-act="pnViewDl">Download PDF</button>`:""}</div>`);
 const fallback=()=>`<div class="paper-wrap">${slipHTML(u,c,S.settings,doc||{})}</div>`;
 try{const bytes=slipPdf(u,c,S.settings,doc||{},sf,S.hr[u],await logoJpeg());S.pnViewPdf={name,bytes};const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));const box=document.getElementById("fileBox");if(!box)return;box.className="";
  box.innerHTML=`<iframe src="${url}" title="Payslip" style="width:100%;height:75vh;border:1px solid var(--line);border-radius:8px;background:#fff"></iframe><details style="margin-top:8px"><summary class="small">PDF not showing? View as page</summary><div style="margin-top:8px">${fallback()}</div></details>`}
 catch(e){const box=document.getElementById("fileBox");if(box){box.className="";box.innerHTML=fallback()}}}
ACT.psView=async()=>{const u=S.openStaff,id=S.openPid;const doc=(S.payDocs[u]||{})[id];const editable=!doc||doc.status==="rejected";const[from,to]=id.split("_");let c;
 if(doc&&doc.calc&&!editable)c=doc.calc;else{const def=hoursPolicy(u,id);S.polOverride={id,offset:S.f.f_pspolOffset!==undefined?S.f.f_pspolOffset:def.offset,deduct:S.f.f_pspolDeduct!==undefined?S.f.f_pspolDeduct:def.deduct};try{c=computePeriod(u,from,to,(doc&&doc.adjustments)||S.f.draftAdj||[])}finally{S.polOverride=null}}
 await slipViewer(u,withDays(u,c),doc,id)};
const _paySheetV18=paySheet;
paySheet=function(){const h=_paySheetV18();const btn=`<div class="row" style="gap:10px"><button class="btn gold" data-act="psView">View payslip full size</button><span class="small muted">or click the payslip below</span></div>`;const i=h.indexOf('<div class="paper-wrap">');return i>=0?h.slice(0,i)+btn+h.slice(i):h};
/* click a payslip or contract preview to see it large */
function enlargeDoc(html){let o=document.getElementById("docZoom");if(!o){o=document.createElement("div");o.id="docZoom";document.body.appendChild(o)}
 o.innerHTML=`<div style="position:fixed;inset:0;z-index:950;background:rgba(0,0,0,.75);overflow:auto;padding:16px" data-zoomclose="1"><div style="max-width:980px;margin:0 auto"><div class="row between" style="margin-bottom:8px"><span style="color:#fff" class="small">Pinch or scroll to read · tap outside to close</span><button class="btn" data-zoomclose="1">Close</button></div><div style="background:#fff;border-radius:8px;overflow:auto">${html}</div></div></div>`}
document.addEventListener("click",e=>{const z=e.target.closest&&e.target.closest("[data-zoomclose]");if(z&&(e.target===z||z.tagName==="BUTTON")){const o=document.getElementById("docZoom");if(o)o.innerHTML="";return}
 const pw=e.target.closest&&e.target.closest("#modal .paper-wrap");if(!pw||pw.closest("#fileBox")||e.target.closest("button,a,input,select,textarea,label"))return;
 if(modalRender&&modalRender.fn===paySheet){ACT.psView();return}enlargeDoc(pw.innerHTML)},true);
(function(){const st=document.createElement("style");st.textContent="#modal .paper-wrap{cursor:zoom-in}#fileBox .paper-wrap{cursor:auto}";document.head.appendChild(st)})();

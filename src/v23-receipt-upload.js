/* ================= V23: receipt upload shows straight away (and keeps what you typed) ================= */
function keepModalInputs(){document.querySelectorAll('#modal input[id^="f_"],#modal textarea[id^="f_"],#modal select[id^="f_"]').forEach(i=>{if(i.type==="file")return;S.f[i.id]=i.type==="checkbox"?i.checked:i.value})}
document.addEventListener("change",async e=>{const t=e.target;if(!t||t.type!=="file"||!t.closest||!t.closest("#modal"))return;keepModalInputs();if(t.id!=="receiptFile")return;
 e.stopImmediatePropagation();const f=t.files&&t.files[0];if(!f)return;const u=S.openStaff,id=S.openPid;S.receiptBusy=true;if(modalRender)drawModal();toast("Uploading receipt…");
 try{const assets=await claude.use("assets");const up=await assets.upload(f);const receipt={id:up.id,name:f.name,type:up.contentType,size:up.sizeBytes,at:new Date().toISOString()};
  await S.db.doc(`hr/${u}/pay/${id}`).update({receipt});const d=(S.payDocs[u]||{})[id];if(d)d.receipt=receipt;toast("Receipt uploaded")}
 catch(err){toast("Couldn't upload the receipt"+(err&&err.message?": "+err.message:". Try again."))}
 finally{S.receiptBusy=false;if(modalRender){keepModalInputs();drawModal()}}},true);
const _paySheetV23=paySheet;
paySheet=function(){let h=_paySheetV23();if(S.receiptBusy)h=h.replace(/(Replace receipt|Upload payment receipt)<input type="file" id="receiptFile"/,'Uploading…<input type="file" id="receiptFile" disabled');return h};

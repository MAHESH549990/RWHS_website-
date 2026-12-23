const $=s=>document.querySelector(s);
let records=[],busy=false;
const msg=s=>$('#message').textContent=s;
async function api(path,options={}){
 const r=await fetch(path,options);
 if(!r.ok){const body=await r.json().catch(()=>null);throw Error(body?.error||`Request failed (HTTP ${r.status}).`)}
 return r;
}
function actions(){
 const block=$('#block').value,site=$('#site').value;
 $('#blockZip').disabled=busy||!block;
 $('#siteZip').disabled=busy||!block||!site;
 $('#download').disabled=busy||!records.length;
 $('#simpleZip').disabled=busy||!records.length;
}
function add(tag,className,text){const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e}
function draw(){
 actions();
 const list=$('#photos');list.replaceChildren();
 const query=$('#photoNumber').value.trim().replace(/^REC/i,'');
 const rows=records.filter(r=>(!query||String(r.record_id)===query)&&['block','site','activity'].every(k=>!$('#'+k).value||r[k]===$('#'+k).value));
 $('#count').textContent=rows.length+(rows.length===1?' photo':' photos');
 $('#empty').hidden=rows.length>0;
 for(const row of rows){
  const card=add('article','photo-card'),wrap=add('div','photo-wrap'),img=document.createElement('img'),body=add('div','photo-body');
  img.alt=`${row.activity} at ${row.site}`;img.loading='lazy';
  const source='/api/photos/'+encodeURIComponent(row.id),retry=add('button','photo-retry','Retry photo');retry.type='button';retry.hidden=true;let attempts=0;
  const reload=()=>{retry.hidden=true;img.hidden=false;img.src=source+'?attempt='+attempts};
  img.onerror=()=>{if(!img.isConnected)return;if(attempts++<2)setTimeout(()=>{if(img.isConnected)reload()},700*attempts);else{img.hidden=true;retry.hidden=false}};
  retry.onclick=()=>{attempts=0;reload()};img.src=source;wrap.append(img,retry);
  const top=add('div','card-top');top.append(add('span','tag',row.block),add('span','record','Record '+row.record_id));
  const planned=add('div','planned');planned.append(add('strong','', 'Planned date  '),document.createTextNode(row.target));
  body.append(top,add('h3','site-name',row.site),add('p','activity',row.activity),planned);
  if(row.provenance){
   const details=add('details','source-details'),summary=add('summary','','Source details');details.append(summary);
   for(const [label,value] of [['Selected ZIP SHA-256',row.provenance.zip_sha256],['Audit SHA-256',row.provenance.audit_sha256],['Review ZIP SHA-256',row.provenance.review_sha256],['Selected ZIP notice',row.provenance.source_notice]])details.append(add('p','',label+'\n'+(value||'')));
   body.append(details);
  }
  const replace=add('button','replace-button','↻ Replace');
  replace.type='button';replace.setAttribute('aria-label','Replace photo '+row.record_id);
  replace.onclick=()=>openReplace(row);
  body.append(replace);
  card.append(wrap,body);list.append(card);
 }
}
function refreshFilters(){
 for(const k of ['block','site','activity']){
  const el=$('#'+k),old=el.value;el.replaceChildren(new Option('All '+(k==='activity'?'activities':k+'s'),''));
  const choices=records.filter(r=>k==='block'||!$('#block').value||r.block===$('#block').value).filter(r=>k!=='activity'||!$('#site').value||r.site===$('#site').value);
  for(const value of [...new Set(choices.map(r=>r[k]))].sort((a,b)=>a.localeCompare(b)))el.add(new Option(value,value));
  el.value=old;if(el.selectedIndex<0)el.selectedIndex=0;
 }
}
async function load(){try{records=await(await api('/api/photos')).json();refreshFilters();draw();msg('')}catch(err){msg('Could not load the photo register. '+err.message);$('#empty').hidden=false;actions()}}
$('#block').onchange=()=>{$('#site').value='';$('#activity').value='';refreshFilters();draw()};
$('#site').onchange=()=>{$('#activity').value='';refreshFilters();draw()};
$('#activity').onchange=draw;
$('#photoNumber').oninput=draw;
$('#reset').onclick=()=>{for(const k of ['block','site','activity','photoNumber'])$('#'+k).value='';refreshFilters();draw()};
let selectedPhoto=null;
function openReplace(row){
 selectedPhoto=row;$('#replaceForm').reset();$('#replaceStatus').textContent='';
 $('#replaceInfo').textContent='Record '+row.record_id+' · '+row.site;
 $('#replaceDialog').showModal();
}
$('#cancelReplace').onclick=()=>$('#replaceDialog').close();
$('#replaceDialog').addEventListener('close',()=>{selectedPhoto=null;$('#replaceForm').reset()});
$('#replaceForm').onsubmit=async event=>{
 event.preventDefault();if(!selectedPhoto)return;
 const row=selectedPhoto,file=$('#replacementFile').files[0],key=$('#replacementKey').value;
 if(!file)return;
 const button=event.submitter;button.disabled=true;$('#cancelReplace').disabled=true;
 $('#replaceStatus').textContent='Replacing photo…';
 try{
  await api('/api/photos/'+encodeURIComponent(row.id)+'/replacement',{method:'POST',headers:{'Content-Type':file.type||'application/octet-stream','x-import-token':key},body:file});
  $('#replaceDialog').close();draw();msg('Photo '+row.record_id+' replaced. Original filename retained.');
 }catch(err){$('#replaceStatus').textContent=err.message}
 finally{button.disabled=false;$('#cancelReplace').disabled=false}
};
async function download(fields,format){
 const q=new URLSearchParams();for(const k of fields)if($('#'+k).value)q.set(k,$('#'+k).value);
 const name=[format==='simple'?'RWHS-All-Photos-Simple':'RWHS',...q.values()].map(v=>v.replace(/[^\p{L}\p{M}\p{N} _.-]/gu,'_').slice(0,46)).join('-')+'.zip';
 busy=true;actions();msg('Preparing '+name+'…');
 try{
  const file=window.showSaveFilePicker?await window.showSaveFilePicker({suggestedName:name}):null;
  if(format==='simple')q.set('format','simple');
  const r=await api('/api/archive?'+q);
  if(file)await r.body.pipeTo(await file.createWritable());
  else{const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
  msg('Download ready · '+name);
 }catch(err){msg(err.name==='AbortError'?'Download cancelled':err.message)}finally{busy=false;actions()}
}
$('#simpleZip').onclick=()=>download(['block','site'],'simple');
$('#blockZip').onclick=()=>download(['block']);
$('#siteZip').onclick=()=>download(['block','site']);
$('#download').onclick=()=>download(['block','site','activity']);
load();

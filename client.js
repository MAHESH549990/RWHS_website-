const $=s=>document.querySelector(s);
let key='',records=[],urls=[];
const msg=s=>$('#message').textContent=s;
async function api(path,options={}){
 const headers=new Headers(options.headers);headers.set('Authorization','Bearer '+key);
 const r=await fetch(path,{...options,headers});if(!r.ok){
  const body=await r.json().catch(()=>null);
  throw Error(r.status===401?'Gallery access key invalid.':r.status===403?'Upload key invalid.':body?.error||`Request failed (HTTP ${r.status}).`);
 }return r;
}
let busy=false;
function actions(){
 const block=$('#block').value,site=$('#site').value;
 $('#blockZip').disabled=busy||!block;
 $('#siteZip').disabled=busy||!block||!site;
 $('#download').disabled=busy||!records.length;
}
const previews=new IntersectionObserver(entries=>{
 for(const {target:img,isIntersecting} of entries){
  if(!isIntersecting||!img.isConnected)continue;
  previews.unobserve(img);
  api('/api/photos/'+img.dataset.id).then(r=>r.blob()).then(blob=>{
   if(!img.isConnected)return;
   const u=URL.createObjectURL(blob);urls.push(u);img.src=u;
  }).catch(()=>{img.alt='Preview unavailable'});
 }
},{rootMargin:'300px'});
function draw(){
 previews.disconnect();
 actions();
 for(const u of urls)URL.revokeObjectURL(u);urls=[];
 const list=$('#photos');list.replaceChildren();
 const rows=records.filter(r=>['block','site','activity'].every(k=>!$('#'+k).value||r[k]===$('#'+k).value));
 msg(rows.length+' photos available · flagged records excluded');
 for(const row of rows){
  const a=document.createElement('article'),img=document.createElement('img'),info=document.createElement('div');
  img.alt='Site photo';info.textContent=[row.block,row.site,row.activity,row.record_id?'Record '+row.record_id:'Record not identified','Planned '+row.target,row.provenance?'Selected ZIP SHA-256 '+row.provenance.zip_sha256+' · Audit workbook SHA-256 '+row.provenance.audit_sha256+' · Review ZIP SHA-256 '+row.provenance.review_sha256:''].join(' · ');if(row.provenance){const note=document.createElement('p');note.textContent='Selected ZIP notice: '+row.provenance.source_notice;info.append(note)}a.append(img,info);list.append(a);
  img.dataset.id=row.id;previews.observe(img);
 }
}
async function load(){
 records=await(await api('/api/photos')).json();
 refreshFilters();
 draw();
}
function refreshFilters(){
 for(const k of ['block','site','activity']){
  const el=$('#'+k),old=el.value;el.replaceChildren(new Option('All',''));
  for(const v of [...new Set(records.filter(r=>k==='block'||!$('#block').value||r.block===$('#block').value)
    .filter(r=>k!=='activity'||!$('#site').value||r.site===$('#site').value).map(r=>r[k]))].sort())el.add(new Option(v,v));
  el.value=old;
  if(el.selectedIndex<0)el.selectedIndex=0;
 }

}
$('#unlock').onsubmit=async e=>{e.preventDefault();key=$('#key').value;try{await load();$('#content').hidden=false;$('#unlock').hidden=true;$('#key').value=''}catch(err){key='';msg(err.message)}};
$('#block').onchange=()=>{$('#site').value='';$('#activity').value='';refreshFilters();draw()};
$('#site').onchange=()=>{$('#activity').value='';refreshFilters();draw()};
$('#activity').onchange=draw;
async function download(fields){
 const q=new URLSearchParams();
 for(const k of fields)if($('#'+k).value)q.set(k,$('#'+k).value);
 const name=['RWHS',...q.values()].map(v=>v.replace(/[^\p{L}\p{M}\p{N} _.-]/gu,'_').slice(0,46)).join('-')+'.zip';
 busy=true;actions();msg('Preparing '+name);
 try{
  const file=window.showSaveFilePicker?await window.showSaveFilePicker({suggestedName:name}):null;
  const r=await api('/api/archive?'+q);
  if(file)await r.body.pipeTo(await file.createWritable());
  else{
   const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');
   a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  msg('ZIP ready · '+name);
 }catch(err){msg(err.name==='AbortError'?'Download cancelled':err.message)}
 finally{busy=false;actions()}
}
$('#blockZip').onclick=()=>download(['block']);
$('#siteZip').onclick=()=>download(['block','site']);
$('#download').onclick=()=>download(['block','site','activity']);

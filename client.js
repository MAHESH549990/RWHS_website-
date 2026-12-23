const $=s=>document.querySelector(s);
let records=[],urls=[],busy=false,renderVersion=0;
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
}
function add(tag,className,text){const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e}
const previews=new IntersectionObserver(entries=>{
 for(const {target:img,isIntersecting} of entries){
  if(!isIntersecting||!img.isConnected)continue;
  previews.unobserve(img);const generation=renderVersion;
  api('/api/photos/'+encodeURIComponent(img.dataset.id)).then(r=>r.blob()).then(blob=>{
   if(!img.isConnected||generation!==renderVersion)return;
   const url=URL.createObjectURL(blob);urls.push(url);img.src=url;
  }).catch(()=>{img.alt='Photo preview unavailable'});
 }
},{rootMargin:'350px'});
function draw(){
 renderVersion++;previews.disconnect();actions();
 for(const url of urls)URL.revokeObjectURL(url);urls=[];
 const list=$('#photos');list.replaceChildren();
 const rows=records.filter(r=>['block','site','activity'].every(k=>!$('#'+k).value||r[k]===$('#'+k).value));
 $('#count').textContent=rows.length+(rows.length===1?' photo':' photos');
 $('#empty').hidden=rows.length>0;
 for(const row of rows){
  const card=add('article','photo-card'),wrap=add('div','photo-wrap'),img=document.createElement('img'),body=add('div','photo-body');
  img.alt=`${row.activity} at ${row.site}`;img.loading='lazy';img.dataset.id=row.id;wrap.append(img);
  const top=add('div','card-top');top.append(add('span','tag',row.block),add('span','record','Record '+row.record_id));
  const planned=add('div','planned');planned.append(add('strong','', 'Planned date  '),document.createTextNode(row.target));
  body.append(top,add('h3','site-name',row.site),add('p','activity',row.activity),planned);
  if(row.provenance){
   const details=add('details','source-details'),summary=add('summary','','Source details');details.append(summary);
   for(const [label,value] of [['Selected ZIP SHA-256',row.provenance.zip_sha256],['Audit SHA-256',row.provenance.audit_sha256],['Review ZIP SHA-256',row.provenance.review_sha256],['Selected ZIP notice',row.provenance.source_notice]])details.append(add('p','',label+'\n'+(value||'')));
   body.append(details);
  }
  card.append(wrap,body);list.append(card);previews.observe(img);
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
$('#reset').onclick=()=>{for(const k of ['block','site','activity'])$('#'+k).value='';refreshFilters();draw()};
async function download(fields){
 const q=new URLSearchParams();for(const k of fields)if($('#'+k).value)q.set(k,$('#'+k).value);
 const name=['RWHS',...q.values()].map(v=>v.replace(/[^\p{L}\p{M}\p{N} _.-]/gu,'_').slice(0,46)).join('-')+'.zip';
 busy=true;actions();msg('Preparing '+name+'…');
 try{
  const file=window.showSaveFilePicker?await window.showSaveFilePicker({suggestedName:name}):null;
  const r=await api('/api/archive?'+q);
  if(file)await r.body.pipeTo(await file.createWritable());
  else{const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}
  msg('Download ready · '+name);
 }catch(err){msg(err.name==='AbortError'?'Download cancelled':err.message)}finally{busy=false;actions()}
}
$('#blockZip').onclick=()=>download(['block']);
$('#siteZip').onclick=()=>download(['block','site']);
$('#download').onclick=()=>download(['block','site','activity']);
load();

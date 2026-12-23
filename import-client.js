'use strict';
const form=document.querySelector('#import-form'),status=document.querySelector('#status'),button=document.querySelector('#start');
form.addEventListener('submit',async event=>{
 event.preventDefault();const token=document.querySelector('#token').value,file=document.querySelector('#file').files[0];
 if(token.length<32||!file){status.textContent='Choose a ZIP and enter the import key.';return}
 button.disabled=true;status.textContent='Reading ZIP. Please keep this page open.';
 const totals={added:0,skippedId:0,skippedDuplicate:0,errors:0};let done=0;
 try{
  const zip=await JSZip.loadAsync(file),items=[];
  zip.forEach((name,entry)=>{if(!entry.dir&&/\.(jpe?g|png|webp)$/i.test(name))items.push({name,entry})});
  if(!items.length)throw Error('No images found in ZIP');
  if(items.length>5000)throw Error('ZIP has more than 5000 images');
  const manifestFile=zip.file('__manifest.json');const manifest=manifestFile?JSON.parse(await manifestFile.async('string')):null;
  if(manifest&&(!manifest.records||!manifest.excelSha256))throw Error('Invalid Excel manifest');
  let prepared=false;
  while(!prepared){
   const response=await fetch('/import-prepare',{method:'POST',headers:{'x-import-token':token}});
   const check=await response.json().catch(()=>({error:'Existing photo check failed (HTTP '+response.status+').'}));
   if(!response.ok)throw Error(check.error);
   status.textContent=`Checking existing photos ${check.done} of ${check.total}; keep this page open.`;
   prepared=check.complete;
  }
  for(let i=0;i<items.length;i+=3){
   const batch=new JSZip();
   for(const item of items.slice(i,i+3)){
    const bytes=await item.entry.async('uint8array');
    if(bytes.length>5*1024*1024)throw Error('Image exceeds 5 MB: '+item.name);
    batch.file(item.name,bytes,{compression:'STORE'});
   }
   if(manifest){const records={};for(const item of items.slice(i,i+3)){if(!manifest.records[item.name])throw Error('Missing Excel match for '+item.name);records[item.name]=manifest.records[item.name]}batch.file('__manifest.json',JSON.stringify({excelSha256:manifest.excelSha256,records}))}
   const body=await batch.generateAsync({type:'blob',compression:'STORE'});
   const response=await fetch('/import-zip',{method:'POST',headers:{'content-type':'application/zip','x-import-token':token},body});
   const result=await response.json().catch(()=>({error:'Import request failed (HTTP '+response.status+').'}));
   if(!response.ok)throw Error(result.error);
   totals.added+=result.added;totals.skippedId+=result.skippedId;totals.skippedDuplicate+=result.skippedDuplicate;totals.errors+=result.errors.length;
   done+=result.total;status.textContent=`Checked ${done} of ${items.length}; imported ${totals.added}; existing IDs ${totals.skippedId}; exact duplicates ${totals.skippedDuplicate}; failed ${totals.errors}.`;
   if(result.errors.length)throw Error('Record '+result.errors[0].record+': '+result.errors[0].error);
  }
  status.textContent=`Complete. Imported ${totals.added}; existing IDs skipped ${totals.skippedId}; exact duplicates skipped ${totals.skippedDuplicate}.`;
  document.querySelector('#token').value='';
 }catch(error){status.textContent=`Stopped after ${done} photos; ${totals.added} imported. ${error.message}. Check the gallery before retrying.`}finally{button.disabled=false}
});

'use strict';
const form=document.querySelector('#import-form'),status=document.querySelector('#status'),button=document.querySelector('#start');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
form.addEventListener('submit',async event=>{
 event.preventDefault();button.disabled=true;
 try{
  const token=document.querySelector('#token').value,file=document.querySelector('#file').files[0];
  if(token.length<32||!file)throw Error('Choose a validated file and enter the import key.');
  status.textContent='Reading validated records…';
  const input=JSON.parse(await file.text());
  if(!Array.isArray(input.records)||!input.records.length||input.records.length>5000)throw Error('Invalid import file.');
  let completed=0;
  for(const item of input.records){
   let last='Network error',done=false;
   for(let attempt=0;attempt<3;attempt++){
    try{
     const r=await fetch('/import',{method:'POST',headers:{'content-type':'application/json','x-import-token':token},body:JSON.stringify(item),signal:AbortSignal.timeout(60000),redirect:'error'});
     if(r.status===201){done=true;break}
     last='HTTP '+r.status;if(r.status!==429&&r.status<500)break;
    }catch{last='Network error or timeout'}
    if(attempt<2)await wait(500*(2**attempt));
   }
   if(!done)throw Error(`Stopped at record ${item.photo?.record_id||'?'} after ${completed} imports. ${last}.`);
   status.textContent=`Imported ${++completed} of ${input.records.length} photos.`;
  }
  status.textContent=`Import complete. ${completed} of ${input.records.length} photos imported.`;
  document.querySelector('#token').value='';
 }catch(error){status.textContent=error.message}
 finally{button.disabled=false}
});

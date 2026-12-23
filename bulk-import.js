#!/usr/bin/env node
'use strict';
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const path=require('node:path');
const Zip=require('adm-zip');
const Excel=require('exceljs');
const sharp=require('sharp');
const {readAudit}=require('./archive');
const {MAX_IMAGE,valid,sha}=require('./policy');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const normalize=s=>String(s||'').replace(/\s+/g,' ').trim();
const headers=['RECORD_ID','BLOCK','SITE','ACTIVITY','ORIGINAL_RECORDED_TIME','TARGET_DATETIME','CONVERSION_STATUS','METHOD_USED','ERROR_DETAILS','ZIP_OUTPUT_PATH','UPLOAD_NAME','AUDIT_MATCH'];
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function prepare(zipPath,auditPath,reviewPath){
 const audit=await readAudit(auditPath);
 const zipHash=sha(await fs.readFile(zipPath)),auditHash=sha(await fs.readFile(auditPath));
 const reviewHash=sha(await fs.readFile(reviewPath));
 const reviewZip=new Zip(reviewPath),reviewEntries=reviewZip.getEntries().filter(e=>e.entryName==='Excel/Review.xlsx');
 if(reviewEntries.length!==1||reviewEntries[0].header.size>10*1024*1024)throw Error('Missing or oversized review workbook');
 const reviewBook=new Excel.Workbook();await reviewBook.xlsx.load(reviewEntries[0].getData());
 const reviewSheet=reviewBook.getWorksheet('Sequence');
 const reviewHeaders=['Record ID','Block','Site','Activity','Planned date and time','Original recorded time','Decision','Reason'];
 if(!reviewSheet||reviewHeaders.some((v,i)=>reviewSheet.getRow(1).getCell(i+1).text!==v))throw Error('Invalid review workbook headers');
 const reviews=new Map();
 for(let n=2;n<=reviewSheet.rowCount;n++){
  const rr=reviewSheet.getRow(n),cells=reviewHeaders.map((_,i)=>normalize(rr.getCell(i+1).text));
  if(!/^\d{1,20}$/.test(cells[0])||reviews.has(cells[0]))throw Error(`Invalid or duplicate review ID at row ${n}`);
  reviews.set(cells[0],cells);
 }
 const zip=new Zip(zipPath), entries=zip.getEntries(),map=new Map();
 for(const e of entries){
  const n=e.entryName;
  if(n.includes('\\')||n.startsWith('/')||n.split('/').some(s=>s==='..')||map.has(n))throw Error('Unsafe or duplicate ZIP path');
  map.set(n,e);
 }
 const readme=map.get('Read Me.txt');
 if(!readme||readme.header.size>8192)throw Error('Missing or oversized selected ZIP notice');
 const notice=readme.getData().toString('utf8');
 if(!notice.trim()||Buffer.from(notice,'utf8').length!==readme.header.size)throw Error('Invalid selected ZIP notice');
 const workbook=map.get('Excel/Photo-register.xlsx');
 if(!workbook||workbook.header.size>10*1024*1024)throw Error('Missing or oversized register');
 const book=new Excel.Workbook();await book.xlsx.load(workbook.getData());
 const sheet=book.getWorksheet('Photo register');
 if(!sheet||headers.some((h,i)=>sheet.getRow(1).getCell(i+1).text!==h))throw Error('Unexpected register headers');
 const ids=new Set(),paths=new Set(),contents=new Set(),prepared=[];
 for(let i=2;i<=sheet.rowCount;i++){
  const row=sheet.getRow(i),get=j=>normalize(row.getCell(j).text);
  const id=get(1),block=get(2),site=get(3),activity=get(4),target=get(6),imagePath=get(10),filename=get(11);
  if(!/^\d{1,20}$/.test(id)||ids.has(id))throw Error(`Invalid or duplicate record ID at row ${i}`);
  if(!/^\d{4}-\d{2}-\d{2}, \d{2}:\d{2}:\d{2}$/.test(target))throw Error(`Invalid planned time at row ${i}`);
  if([block,site,activity,filename].some(v=>!v||v.length>150)||get(12)!=='Matched')throw Error(`Invalid or unmatched metadata at row ${i}`);
  const review=reviews.get(id);
  if(!review||review[6]!=='Eligible'||review[7]||[id,block,site,activity].some((v,k)=>v!==review[k])||target.replace(',','')!==review[4]||get(5)!==review[5])throw Error(`Record excluded or mismatch in review at row ${i}`);
  const original=audit.get(id);
  if(!original||[id,block,site,activity].some((v,k)=>v!==normalize(original[k]))||[5,6,7,8,9].some(j=>get(j)!==normalize(original[j-1])))throw Error(`Audit mismatch at row ${i}`);
  if(!imagePath.startsWith('Photos/')||paths.has(imagePath)||!map.has(imagePath))throw Error(`Missing or duplicate image path at row ${i}`);
  const entry=map.get(imagePath);
  if(entry.isDirectory||entry.header.size>MAX_IMAGE)throw Error(`Invalid image size at row ${i}`);
  const data=entry.getData(),checksum=hash(data);
  if(contents.has(checksum))throw Error(`Duplicate photo bytes at row ${i}`);
  const meta=await sharp(data,{failOn:'warning',limitInputPixels:40000000}).metadata();
  if(!['jpeg','png','webp'].includes(meta.format)||meta.pages>1)throw Error(`Unsupported image at row ${i}`);
  await sharp(data,{failOn:'warning',limitInputPixels:40000000}).rotate().raw().toBuffer();
  const photo={id:id+'-0',record_id:id,block,site,activity,target:target.replace(',',''),filename,ext:meta.format,checksum};
  const provenance={selection:'selected',zip_sha256:zipHash,audit_sha256:auditHash,review_sha256:reviewHash,source_notice:notice,audit_match:get(12),issues:[]};
  if(!valid(photo,original,provenance))throw Error(`Record is not eligible at row ${i}`);
  ids.add(id);paths.add(imagePath);contents.add(checksum);
  prepared.push({photo,audit:original,provenance,imagePath});
 }
 if(!prepared.length)throw Error('No photos to import');
 const extra=entries.filter(e=>!e.isDirectory&&e.entryName.startsWith('Photos/')&&!paths.has(e.entryName));
 if(extra.length)throw Error('ZIP contains unlisted photos');
 return {zip,prepared};
}
function endpoint(value){
 const u=new URL(value);
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/import')throw Error('Endpoint must end in /import and have no credentials, query or fragment');
 if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('HTTPS is required except on localhost');
 return u;
}
async function run(opts,dependencies={}){
 const {zip,prepared}=await prepare(opts.zip,opts.audit,opts.review);
 if(opts.dryRun)return {prepared:prepared.length,imported:0,failed:0,dryRun:true};
 const url=endpoint(opts.url),token=opts.token;
 if(typeof token!=='string'||token.length<32)throw Error('IMPORT_TOKEN must be at least 32 characters');
 const send=dependencies.fetch||fetch, pause=dependencies.delay||delay;
 let imported=0,failed=0,failedRecord=null;
 for(const item of prepared){
  const image=zip.getEntry(item.imagePath).getData();
  if(hash(image)!==item.photo.checksum)throw Error('Image changed after validation');
  let ok=false;
  for(let attempt=0;attempt<3;attempt++){
   try{
    const response=await send(url,{method:'POST',headers:{'content-type':'application/json','x-import-token':token},body:JSON.stringify({photo:item.photo,audit:item.audit,provenance:item.provenance,image:image.toString('base64')}),signal:AbortSignal.timeout(30000),redirect:'error'});
    if(response.status===201){ok=true;break;}
    if(response.status!==429&&response.status<500)break;
   }catch{}
   if(attempt<2)await pause(250*2**attempt);
  }
  if(!ok){failed++;failedRecord=item.photo.record_id;break;}
  imported++;
 }
 return {prepared:prepared.length,imported,failed,failedRecord,dryRun:false};
}
function args(argv){
 const o={dryRun:true};
 for(let i=0;i<argv.length;i++){
  const a=argv[i];
  if(a==='--execute')o.dryRun=false;
  else if(['--zip','--audit','--review','--url'].includes(a)&&argv[i+1]&&!argv[i+1].startsWith('--'))o[a.slice(2)]=argv[++i];
  else throw Error('Usage: node bulk-import.js --zip SELECTED.zip --audit AUDIT.xlsx --review REVIEW.zip [--url HTTPS_URL/import --execute]');
 }
 if(!o.zip||!o.audit||!o.review||(!o.dryRun&&!o.url))throw Error('ZIP, audit and review are required; execution also requires URL');
 o.token=process.env.IMPORT_TOKEN;
 return o;
}
if(require.main===module)run(args(process.argv.slice(2))).then(r=>{console.log(JSON.stringify(r));if(r.failed)process.exitCode=1}).catch(e=>{console.error('Import failed:',e.message);process.exitCode=1});
module.exports={prepare,run,args,endpoint};

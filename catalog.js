const Excel=require('exceljs');
const fs=require('node:fs/promises');
const path=require('node:path');
const sharp=require('sharp');
const crypto=require('node:crypto');
const {readAudit}=require('./archive');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const normalize=s=>String(s).replace(/\s+/g,' ').trim();
function groups(rows,key){
 const map=new Map();
 for(const row of rows){
  const k=row[key];if(!k)continue;
  if(!map.has(k))map.set(k,[]);
  map.get(k).push(row);
 }
 return map;
}
function flag(rows,key,label){
 for(const set of groups(rows,key).values())if(set.length>1){
  const reason=label+' · '+set.map(x=>x.record_id).join(', ');
  for(const row of set)row.issues.push(reason);
 }
}
async function inspect(bytes){
 const img=sharp(bytes,{failOn:'warning',limitInputPixels:40000000});
 const meta=await img.metadata();
 if(!['jpeg','png','webp'].includes(meta.format)||meta.pages>1)throw Error('Unsupported format');
 const {data,info}=await img.rotate().ensureAlpha().raw().toBuffer({resolveWithObject:true});
 const pixels=info.width+'x'+info.height+':'+hash(data);
 const thumb=await sharp(data,{raw:info}).resize(24,24,{fit:'fill'}).removeAlpha().raw().toBuffer();
 return {pixels,thumb,ext:meta.format,checksum:hash(bytes)};
}
function similar(a,b){
 let sum=0;
 for(let i=0;i<a.length;i++){
  sum+=Math.abs(a[i]-b[i]);
  if(sum>3*a.length)return false;
 }
 return true;
}
async function* files(dir){
 for(const e of await fs.readdir(dir,{withFileTypes:true})){
  const file=path.join(dir,e.name);
  if(e.isDirectory())yield* files(file);
  else if(e.isFile()&&/\.(jpe?g|webp|png)$/i.test(e.name))yield file;
 }
}
async function catalog(dir){
 const audit=await readAudit(path.join(dir,'RWHS_Conversion_Audit_Report.xlsx'));
 const book=new Excel.Workbook();
 await book.xlsx.readFile(path.join(dir,'RWHS-Photo-Review-245.xlsx'));
 const rows=[];
 book.getWorksheet('All records').eachRow((r,n)=>{
  if(n===1)return;
  const val=i=>normalize(r.getCell(i).text);
  const id=val(1),a=audit.get(id);
  if(!/^\d+$/.test(id))throw Error('Invalid ID at row '+n);
  const row={record_id:id,id,block:val(2),site:val(3),activity:val(4),source:val(10),render:val(11),
   target:val(12)+' '+val(13),schedule:val(15),issues:[],paths:[]};
  if(!a||[1,2,3,4].some(i=>val(i)!==normalize(a[i-1]))||val(5)!==a[6]||a[5]!==val(12)+', '+val(13))row.issues.push('Workbook mismatch');
  if(val(5)!=='READY')row.issues.push('Conversion error');
  if(val(8)!=='OK'&&val(9)!=='OK')row.issues.push('Both links flagged');
  if(row.schedule!=='No flag in checks')row.issues.push(row.schedule||'Schedule unavailable');
  rows.push(row);
 });
 const byId=groups(rows,'id');
 if(byId.size!==rows.length||[...audit.keys()].some(k=>!byId.has(k)))throw Error('Check missing or duplicate IDs');
 flag(rows,'source','Shared source URL');flag(rows,'render','Shared Render URL');
 const unmatched=[];
 for await(const file of files(path.join(dir,'Photos'))){
  const id=path.basename(file).match(/^(?:REC[_ -]?)?(\d+)(?=[._ -])/i)?.[1];
  if(byId.has(id))byId.get(id)[0].paths.push(file);
  else unmatched.push(path.relative(dir,file));
 }
 const photos=[];
 for(const row of rows){
  if(!row.paths.length)row.issues.push('No local photo');
  if(row.paths.length>1)row.issues.push('Multiple photos for ID');
  for(const [i,file] of row.paths.entries()){
   const photo={...row,file,id:row.id+'-'+i,filename:path.basename(file)};
   try{
    if((await fs.stat(file)).size>32*1024*1024)throw Error('Large image');
    Object.assign(photo,await inspect(await fs.readFile(file)));
   }catch{row.issues.push('Unreadable, unsupported or oversized photo');continue}
   photos.push(photo);
  }
 }
 flag(photos,'pixels','Duplicate pixels');
 for(let i=0;i<photos.length;i++){
  const a=photos[i];
  for(const b of photos.slice(i+1)){
   if(a.pixels!==b.pixels&&similar(a.thumb,b.thumb)){
    a.issues.push('Similar to '+b.record_id);b.issues.push('Similar to '+a.record_id);
   }
  }
 }
 photos.sort((a,b)=>a.target.localeCompare(b.target)||Number(a.record_id)-Number(b.record_id));
 return {rows,photos,audit,unmatched};
}
async function verified(row){
 const bytes=await fs.readFile(row.file);
 if(hash(bytes)!==row.checksum)throw Error('Photo changed. Restart to rescan.');
 return bytes;
}
module.exports={catalog,verified,inspect,similar,flag};

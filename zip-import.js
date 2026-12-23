'use strict';
const Zip=require('adm-zip');
const sharp=require('sharp');
const {sha,valid,fingerprint,MAX_IMAGE}=require('./policy');
const notice='Photo uploaded from a ZIP batch; scheduling and review not verified.';
const excelNotice='Metadata matched to the supplied Excel; time is a schedule and not verified capture time.';
const labelKey=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
async function pixelHash(bytes){
 const {data,info}=await sharp(bytes,{failOn:'warning',limitInputPixels:40000000}).rotate().removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
 return info.width+'x'+info.height+':'+sha(data);
}
function parsePath(name){
 if(name.includes('\\')||name.startsWith('/')||name.split('/').some(x=>x==='..'||x==='.'||x===''))return null;
 const p=name.split('/'),m=p.at(-1).match(/^REC[_ -]?(\d+)\.(jpe?g|png|webp)$/i);
 if(p.length<4||!m)return null;
 const [block,site,activity]=p;
 if([block,site,activity].some(x=>!x||x.length>150))return null;
 return {block,site,activity,id:m[1],filename:p.at(-1)};
}
async function importZip(bytes,{pool,photos,audit,byId,load,pixelCache={pixels:new Set(),seen:new Set()}}){
 const zip=new Zip(bytes), entries=zip.getEntries().filter(x=>!x.isDirectory), zipHash=sha(bytes);
 if(entries.length>5000)throw Error('ZIP has too many files');
 const candidates=[]; let total=0;
 for(const e of entries){
  if(!/\.(jpe?g|png|webp)$/i.test(e.entryName))continue;
  const parts=parsePath(e.entryName); if(!parts)throw Error('Invalid image path: '+e.entryName);
  if(e.header.size>MAX_IMAGE)throw Error('Image exceeds 5 MB: '+e.entryName);
  total+=e.header.size;if(total>1024*1024*1024)throw Error('ZIP expands beyond 1 GB');
  candidates.push({entry:e,...parts});
 }
 if(!candidates.length)throw Error('No images found in block/site/activity folders');
 const manifests=entries.filter(e=>e.entryName==='__manifest.json');let manifest=null;
 if(manifests.length>1)throw Error('Duplicate manifest');
 if(manifests.length){if(manifests[0].header.size>1024*1024)throw Error('Manifest too large');manifest=JSON.parse(manifests[0].getData().toString('utf8'));if(!/^[0-9a-f]{64}$/.test(manifest.excelSha256||'')||!manifest.records||Array.isArray(manifest.records))throw Error('Invalid Excel manifest');}
 if(manifest)for(const item of candidates){const row=manifest.records[item.entry.entryName];if(!row||row.id!==item.id||['block','site','activity'].some(k=>labelKey(row[k])!==labelKey(item[k]))||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.target||'')||!/^[0-9a-f]{64}$/.test(row.imageSha256||''))throw Error('Excel manifest mismatch: '+item.entry.entryName);}
 const ids=new Set(),checksums=new Set(photos.map(x=>x.checksum)),pixels=pixelCache.pixels;
 for(const row of photos){if(pixelCache.seen.has(row.id))continue;const image=await load(row);pixels.add(await pixelHash(image));pixelCache.seen.add(row.id);}
 let added=0, skippedId=0, skippedDuplicate=0; const errors=[];
 for(const item of candidates){
  if(ids.has(item.id)||byId.has(item.id+'-0')){skippedId++;continue;} ids.add(item.id);
  try{
   const image=item.entry.getData(); if(!image.length||image.length>MAX_IMAGE)throw Error('Invalid size');
   const checksum=sha(image), pixel=await pixelHash(image);
   if(checksums.has(checksum)||pixels.has(pixel)){skippedDuplicate++;continue;}
   const meta=await sharp(image,{failOn:'warning',limitInputPixels:40000000}).metadata();
   if(!['jpeg','png','webp'].includes(meta.format)||meta.pages>1)throw Error('Invalid image format');
   const m=manifest?.records[item.entry.entryName];
   if(m&&m.imageSha256!==checksum)throw Error('Image does not match Excel manifest');
   const photo={id:item.id+'-0',record_id:item.id,block:m?.block||item.block,site:m?.site||item.site,activity:m?.activity||item.activity,target:m?.target||'Not provided',filename:item.filename,ext:meta.format,checksum};
   const a=[item.id,photo.block,photo.site,photo.activity,'',m?.target||'',m?'EXCEL MATCHED':'NOT REVIEWED','','',item.entry.entryName];
   const provenance=m?{selection:'excel-matched-zip',zip_sha256:zipHash,audit_sha256:manifest.excelSha256,source_notice:excelNotice}:{selection:'direct-zip',zip_sha256:zipHash,source_notice:notice};
   if(!valid(photo,a,provenance))throw Error('Invalid metadata');
   await pool.execute('INSERT INTO rwhs_gallery_v2 (id,record_id,block,site,activity,target,filename,ext,checksum,payload_hash,audit_json,provenance_json,bytes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',[photo.id,photo.record_id,photo.block,photo.site,photo.activity,photo.target,photo.filename,photo.ext,photo.checksum,fingerprint(photo,a,provenance),JSON.stringify(a),JSON.stringify(provenance),image]);
   const row={...photo,provenance,issues:[]};photos.push(row);byId.set(row.id,row);audit.set(row.record_id,a);checksums.add(checksum);pixels.add(pixel);pixelCache.seen.add(row.id);added++;
  }catch(e){errors.push({record:item.id,error:String(e.message).slice(0,200)});}
 }
 return {added,skippedId,skippedDuplicate,errors,total:candidates.length};
}
module.exports={importZip,parsePath,pixelHash};

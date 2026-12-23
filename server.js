const express=require('express');
const crypto=require('node:crypto');
const path=require('node:path');
const sharp=require('sharp');
const {catalog,verified}=require('./catalog');
const {sendArchive,sendSimpleArchive}=require('./archive');
const db=require('./db');
const {importZip,pixelHash}=require('./zip-import');
const {siteLabel,activityLabel}=require('./site-label');
const {MAX_IMAGE,NOTICE,sha,valid,fingerprint}=require('./policy');
const digest=s=>crypto.createHash('sha256').update(s).digest();

function app(data,key,options={}){
 const api=express();
 const load=options.load||verified;
 api.disable('x-powered-by');
 const byId=new Map(data.photos.map(r=>[r.id,r]));
 const visible=data.photos.filter(p=>!p.issues.length);
 const pixelCache={pixels:new Set(),seen:new Set()};
 api.get('/vendor/jszip.min.js',(req,res)=>res.sendFile(require.resolve('jszip/dist/jszip.min.js')));
 for(const name of ['index.html','style.css','client.js','import.html','import-client.js']){
  api.get(name==='index.html'?'/':'/'+name,(req,res)=>res.sendFile(path.join(__dirname,name)));
 }
 if(options.pool&&process.env.IMPORT_TOKEN){
  if(process.env.IMPORT_TOKEN.length<32)throw Error('IMPORT_TOKEN must be at least 32 characters');
  api.post('/import',(req,res,next)=>{
   const token=req.get('x-import-token')||'';
   if(!crypto.timingSafeEqual(digest(token),digest(process.env.IMPORT_TOKEN)))return res.sendStatus(401);
   next();
  },express.json({limit:'8mb'}),async(req,res)=>{
   try{
    const {photo,audit,provenance,image}=req.body||{};
    if(!valid(photo,audit,provenance)||typeof image!=='string')return res.sendStatus(400);
    if(!/^[A-Za-z0-9+/]*={0,2}$/.test(image)||image.length>Math.ceil(MAX_IMAGE/3)*4)return res.sendStatus(400);
    const bytes=Buffer.from(image,'base64');
    if(!bytes.length||bytes.length>MAX_IMAGE||bytes.toString('base64')!==image||sha(bytes)!==photo.checksum)return res.sendStatus(400);
    const meta=await sharp(bytes,{failOn:'warning',limitInputPixels:40000000}).metadata();
    if(meta.format!==photo.ext||meta.pages>1)return res.sendStatus(400);
    await sharp(bytes,{failOn:'warning',limitInputPixels:40000000}).rotate().raw().toBuffer();
    const digestValue=fingerprint(photo,audit,provenance);
    try{
     await options.pool.execute('INSERT INTO rwhs_gallery_v2 (id,record_id,block,site,activity,target,filename,ext,checksum,payload_hash,audit_json,provenance_json,bytes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',[photo.id,photo.record_id,photo.block,photo.site,photo.activity,photo.target,photo.filename,photo.ext,photo.checksum,digestValue,JSON.stringify(audit),JSON.stringify(provenance),bytes]);
    }catch(error){
     if(error.code!=='ER_DUP_ENTRY')throw error;
     const [existing]=await options.pool.execute('SELECT payload_hash FROM rwhs_gallery_v2 WHERE id=? AND record_id=?',[photo.id,photo.record_id]);
     if(existing.length!==1||existing[0].payload_hash!==digestValue)return res.status(409).json({error:'Record differs from existing data'});
    }
    if(!byId.has(photo.id)){
     const row={...photo,provenance,issues:[]};byId.set(row.id,row);visible.push(row);visible.sort((a,b)=>a.target.localeCompare(b.target)||a.record_id.localeCompare(b.record_id,'en',{numeric:true}));
     data.audit.set(row.record_id,audit);
    }
    res.sendStatus(201);
   }catch{res.status(500).json({error:'Import failed'});}
  });
 }
 if(options.pool&&process.env.IMPORT_TOKEN){
  let running=false;
  api.post('/import-prepare',async(req,res)=>{
   const token=req.get('x-import-token')||'';
   if(!crypto.timingSafeEqual(digest(token),digest(process.env.IMPORT_TOKEN)))return res.sendStatus(401);
   if(running)return res.status(409).json({error:'An import is already running'});
   running=true;
   try{
    const pending=visible.filter(row=>!pixelCache.seen.has(row.id)).slice(0,12);
    for(let i=0;i<pending.length;i+=3){
     const group=pending.slice(i,i+3);
     const hashes=await Promise.all(group.map(async row=>pixelHash(await load(row))));
     group.forEach((row,n)=>{pixelCache.seen.add(row.id);pixelCache.pixels.add(hashes[n])});
    }
    const done=visible.filter(row=>pixelCache.seen.has(row.id)).length;
    res.json({done,total:visible.length,complete:done===visible.length});
   }catch(e){res.status(500).json({error:'Could not check existing photos: '+e.message})}finally{running=false}
  });
  api.post('/import-zip',(req,res,next)=>{const token=req.get('x-import-token')||'';if(!crypto.timingSafeEqual(digest(token),digest(process.env.IMPORT_TOKEN)))return res.sendStatus(401);if(running)return res.status(409).json({error:'An import is already running'});next()},express.raw({type:'application/zip',limit:'24mb'}),async(req,res)=>{
   if(!Buffer.isBuffer(req.body))return res.status(400).json({error:'Choose a ZIP file'});
   running=true;
   try{const result=await importZip(req.body,{pool:options.pool,photos:visible,audit:data.audit,byId,load,pixelCache});res.json(result)}
   catch(e){res.status(400).json({error:e.message})}finally{running=false}
  });
 }
 api.use('/api',(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  next();
 });
 if(options.pool&&process.env.IMPORT_TOKEN){
  api.post('/api/photos/:id/replacement',(req,res,next)=>{
   if(!crypto.timingSafeEqual(digest(req.get('x-import-token')||''),digest(process.env.IMPORT_TOKEN)))return res.sendStatus(401);
   next();
  },express.raw({type:['image/jpeg','image/png','image/webp'],limit:'5mb'}),async(req,res)=>{
   const row=byId.get(req.params.id);
   if(!row||row.issues.length)return res.sendStatus(404);
   if(!Buffer.isBuffer(req.body)||!req.body.length)return res.status(400).json({error:'Choose a JPEG, PNG or WebP image.'});
   try{
    const input=sharp(req.body,{failOn:'warning',limitInputPixels:40000000});
    const meta=await input.metadata();
    if(meta.pages>1||!['jpeg','png','webp'].includes(meta.format))return res.sendStatus(400);
    const image=await input.rotate().toFormat(row.ext).toBuffer();
    if(image.length>MAX_IMAGE)return res.status(400).json({error:'Converted image exceeds 5 MB.'});
    const updated={...row,checksum:sha(image)};
    const audit=data.audit.get(row.record_id);
    if(!valid(updated,audit,row.provenance))return res.status(400).json({error:'Record metadata is unavailable.'});
    const hash=fingerprint(updated,audit,row.provenance);
    const [result]=await options.pool.execute('UPDATE rwhs_gallery_v2 SET bytes=?,checksum=?,payload_hash=? WHERE id=? AND checksum=?',[image,updated.checksum,hash,row.id,row.checksum]);
    if(result.affectedRows!==1)return res.status(409).json({error:'Photo changed. Reload and try again.'});
    Object.assign(row,updated);
    pixelCache.pixels.clear();pixelCache.seen.clear();
    res.json({id:row.id,filename:row.filename});
   }catch{res.status(400).json({error:'Unable to replace this image.'});}
  });
 }
 api.get('/api/photos',(req,res)=>res.json(visible.map(row=>({id:row.id,block:row.block,site:siteLabel(row),activity:activityLabel(row),record_id:row.record_id,target:row.target,provenance:row.provenance}))));
 api.get('/api/photos/:id',async(req,res)=>{
  const row=byId.get(req.params.id);
  if(!row||row.issues.length)return res.sendStatus(404);
  res.type('jpeg').send(await sharp(await load(row)).rotate().resize({width:480,withoutEnlargement:true}).jpeg().toBuffer());
 });
 api.get('/api/archive',async(req,res)=>{
  const chosen=visible.filter(r=>['block','site','activity'].every(k=>!req.query[k]||req.query[k]===(k==='site'?siteLabel(r):k==='activity'?activityLabel(r):r[k])));
  if(!chosen.length)return res.status(404).json({error:'No eligible photos in this selection.'});
  const send=req.query.format==='simple'?sendSimpleArchive:sendArchive;
  await send(res,chosen,data.audit,id=>load(byId.get(id)));
 });
 api.use((err,req,res,next)=>res.headersSent?res.destroy():res.status(500).json({error:'Unable to prepare file. Rescan the collection.'}));
 return api;
}
if(require.main===module)(async()=>{
 const pool=await db.openDatabase();
 const data=await db.records(pool);
 app(data,process.env.GALLERY_TOKEN,{pool,load:row=>db.bytes(pool,row)}).listen(Number(process.env.PORT||3010));
})().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports=app;

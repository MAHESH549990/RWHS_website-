const express=require('express');
const crypto=require('node:crypto');
const path=require('node:path');
const sharp=require('sharp');
const {catalog,verified}=require('./catalog');
const {sendArchive}=require('./archive');
const digest=s=>crypto.createHash('sha256').update(s).digest();

function app(data,key){
 if(!key||key.length<32)throw Error('Set GALLERY_TOKEN to at least 32 random characters');
 const api=express();
 api.disable('x-powered-by');
 const byId=new Map(data.photos.map(r=>[r.id,r]));
 const visible=data.photos.filter(p=>!p.issues.length);
 for(const name of ['index.html','style.css','client.js']){
  api.get(name==='index.html'?'/':'/'+name,(req,res)=>res.sendFile(path.join(__dirname,name)));
 }
 api.use('/api',(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  if(!crypto.timingSafeEqual(digest(req.get('authorization')||''),digest('Bearer '+key)))return res.sendStatus(401);
  next();
 });
 api.get('/api/photos',(req,res)=>res.json(visible.map(({id,block,site,activity,record_id,target})=>({id,block,site,activity,record_id,target}))));
 api.get('/api/photos/:id',async(req,res)=>{
  const row=byId.get(req.params.id);
  if(!row||row.issues.length)return res.sendStatus(404);
  res.type('jpeg').send(await sharp(await verified(row)).rotate().resize({width:480,withoutEnlargement:true}).jpeg().toBuffer());
 });
 api.get('/api/archive',async(req,res)=>{
  const chosen=visible.filter(r=>['block','site','activity'].every(k=>!req.query[k]||req.query[k]===r[k]));
  if(!chosen.length)return res.status(404).json({error:'No eligible photos in this selection.'});
  await sendArchive(res,chosen,data.audit,id=>verified(byId.get(id)));
 });
 api.use((err,req,res,next)=>res.headersSent?res.destroy():res.status(500).json({error:'Unable to prepare file. Rescan the collection.'}));
 return api;
}
if(require.main===module)catalog(process.env.DATA_DIR||'data').then(data=>{
 console.log('Photos available:',data.photos.filter(p=>!p.issues.length).length);
 app(data,process.env.GALLERY_TOKEN).listen(Number(process.env.PORT||3010));
}).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports=app;

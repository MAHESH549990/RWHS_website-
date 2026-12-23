const test=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp'),Zip=require('adm-zip');
const createApp=require('./server'), db=require('./db');
test('ZIP endpoint checks token, saves and restores an unreviewed photo',async t=>{
 const old=process.env.IMPORT_TOKEN;process.env.IMPORT_TOKEN='x'.repeat(40);t.after(()=>{if(old===undefined)delete process.env.IMPORT_TOKEN;else process.env.IMPORT_TOKEN=old});
 const rows=[]; const pool={execute:async(q,v)=>{rows.push({id:v[0],record_id:v[1],block:v[2],site:v[3],activity:v[4],target:v[5],filename:v[6],ext:v[7],checksum:v[8],payload_hash:v[9],audit_json:v[10],provenance_json:v[11],bytes:v[12]})},query:async()=>[rows]};
 const app=createApp({photos:[],audit:new Map()},null,{pool,load:async()=>{throw Error('unexpected')}});const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const z=new Zip();z.addFile('Hurda/Site/Survey/REC42.png',await sharp({create:{width:8,height:8,channels:3,background:'#abc'}}).png().toBuffer());let url='http://127.0.0.1:'+server.address().port+'/import-zip';
 let response=await fetch(url,{method:'POST',headers:{'content-type':'application/zip','x-import-token':'bad'},body:z.toBuffer()});assert.equal(response.status,401);
 response=await fetch(url,{method:'POST',headers:{'content-type':'application/zip','x-import-token':process.env.IMPORT_TOKEN},body:z.toBuffer()});assert.equal(response.status,200);assert.equal((await response.json()).added,1);
 const after=await db.records(pool);assert.equal(after.photos.length,1);assert.equal(after.photos[0].target,'Not provided');assert.equal(after.audit.get('42')[6],'NOT REVIEWED');
});

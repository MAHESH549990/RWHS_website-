const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const Excel=require('exceljs');
const Zip=require('adm-zip');
const sharp=require('sharp');
const {run,endpoint,args,prepare}=require('./bulk-import');
const {sha,fingerprint,MAX_IMAGE}=require('./policy');
const auditHead=['RECORD_ID','BLOCK','SITE','ACTIVITY','ORIGINAL_RECORDED_TIME','TARGET_DATETIME','CONVERSION_STATUS','METHOD_USED','ERROR_DETAILS','ZIP_OUTPUT_PATH'];
const registerHead=[...auditHead,'UPLOAD_NAME','AUDIT_MATCH'];
async function fixture(t,options={}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'rwhs-import-test-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const audit=new Excel.Workbook(),sheet=audit.addWorksheet('Audit_Report');
 sheet.addRow(auditHead);
 const register=new Excel.Workbook(),out=register.addWorksheet('Photo register');out.addRow(registerHead);
 const zip=new Zip();
 const review=new Excel.Workbook(),sequence=review.addWorksheet('Sequence');
 sequence.addRow(['Record ID','Block','Site','Activity','Planned date and time','Original recorded time','Decision','Reason']);
 for(let i=1;i<=2;i++){
  const id=String(i),original=[id,'Block','Site','Survey','2025-01-01 09:00:00','2025-01-02, 10:00:00','READY','-','',''];
  sheet.addRow(original);
  sequence.addRow([id,'Block','Site','Survey','2025-01-02 10:00:00','2025-01-01 09:00:00',options.excluded&&i===1?'Excluded':'Eligible',options.excluded&&i===1?'Duplicate':'']);
  const img=options.oversize&&i===1 ? await sharp(require('crypto').randomBytes(1400*1400*3),{raw:{width:1400,height:1400,channels:3}}).png({compressionLevel:0}).toBuffer() : await sharp({create:{width:10,height:10,channels:3,background:i===1?'red':'blue'}}).png().toBuffer();
  let imagePath=`Photos/Block/Site/${id}.png`;
  const row=[...original];row[9]=imagePath;row.push(`${id}.png`,'Matched');
  if(options.badSecond&&i===2)row[2]='Wrong site';
  out.addRow(row);zip.addFile(imagePath,img);
 }
 if(options.extra)zip.addFile('Photos/unlisted.png',Buffer.from('x'));
 zip.addFile('Read Me.txt',Buffer.from('Synthetic planning copy. Target dates are planned.')) ;
 zip.addFile('Excel/Photo-register.xlsx',Buffer.from(await register.xlsx.writeBuffer()));
 const zipPath=path.join(dir,'selected.zip'),auditPath=path.join(dir,'audit.xlsx');zip.writeZip(zipPath);await audit.xlsx.writeFile(auditPath);
 const reviewZip=new Zip();reviewZip.addFile('Excel/Review.xlsx',Buffer.from(await review.xlsx.writeBuffer()));
 const reviewPath=path.join(dir,'review.zip');reviewZip.writeZip(reviewPath);
 return {zip:zipPath,audit:auditPath,review:reviewPath};
}
test('dry run validates all inputs and never calls network',async t=>{
 const f=await fixture(t);let calls=0;
 const result=await run({...f,dryRun:true},{fetch:()=>{calls++;throw Error('network called')}});
 assert.deepEqual(result,{prepared:2,imported:0,failed:0,dryRun:true});assert.equal(calls,0);
});
test('mismatch and unlisted photos fail before network',async t=>{
 for(const options of [{badSecond:true},{extra:true},{oversize:true},{excluded:true}]){
  const f=await fixture(t,options);let calls=0;
  await assert.rejects(run({...f,dryRun:false,url:'http://localhost/import',token:'x'.repeat(40)},{fetch:()=>{calls++}}));
  assert.equal(calls,0);
 }
});
test('retry and repeat import result in same records with mock server',async t=>{
 const f=await fixture(t),state=new Map();let attempts=0;
 const mock=async (_url,request)=>{attempts++;if(attempts===1)return {status:503};const p=JSON.parse(request.body);state.set(p.photo.record_id,p);return {status:201}};
 const opts={...f,dryRun:false,url:'http://localhost/import',token:'x'.repeat(40)};
 assert.equal((await run(opts,{fetch:mock,delay:async()=>{}})).imported,2);
 const first=JSON.stringify([...state]);
 assert.equal((await run(opts,{fetch:mock,delay:async()=>{}})).imported,2);
 assert.equal(JSON.stringify([...state]),first);assert.equal(state.size,2);assert.equal(attempts,5);
});
test('permanent error stops and reports partial completion',async t=>{
 const f=await fixture(t);let calls=0;
 const r=await run({...f,dryRun:false,url:'http://localhost/import',token:'x'.repeat(40)},{fetch:async()=>({status:++calls===1?201:403}),delay:async()=>{}});
 assert.deepEqual(r,{prepared:2,imported:1,failed:1,failedRecord:'2',dryRun:false});assert.equal(calls,2);
});
test('rejects insecure endpoints and defaults to dry-run',()=>{
 assert.throws(()=>endpoint('http://example.com/import'));
 assert.throws(()=>endpoint('https://example.com/import?secret=x'));
 assert.equal(args(['--zip','a','--audit','b','--review','c']).dryRun,true);
});
test('real local endpoint accepts rerun without duplicate records',async t=>{
 const f=await fixture(t),dbRows=new Map();
 let queries=0;
 const pool={
  execute:async(sql,params)=>{
   if(sql.startsWith('SELECT payload_hash')){let row=dbRows.get(params[0]);return [[...(row&&row.record_id===params[1]?[{payload_hash:row.payload_hash}]:[])]];}
   assert.match(sql,/INSERT INTO rwhs_gallery_v2/);
   const [id,record_id,block,site,activity,target,filename,ext,checksum,payload_hash,audit_json,provenance_json,bytes]=params;
   if(dbRows.has(id)){let e=new Error('duplicate');e.code='ER_DUP_ENTRY';throw e;}
   dbRows.set(id,{id,record_id,block,site,activity,target,filename,ext,checksum,payload_hash,audit_json,provenance_json,bytes});return [[]];
  },
  query:async()=>{queries++;return [[...dbRows.values()].map(({bytes,...row})=>({...row}))]}
 };
 const old=process.env.IMPORT_TOKEN;process.env.IMPORT_TOKEN='s'.repeat(40);
 t.after(()=>{if(old===undefined)delete process.env.IMPORT_TOKEN;else process.env.IMPORT_TOKEN=old});
 const app=require('./server')({photos:[],audit:new Map()},'g'.repeat(40),{pool,load:async row=>dbRows.get(row.id).bytes});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 t.after(()=>server.close());
 const options={...f,dryRun:false,url:`http://127.0.0.1:${server.address().port}/import`,token:process.env.IMPORT_TOKEN};
 assert.equal((await run(options)).imported,2);assert.equal((await run(options)).imported,2);
 assert.equal(dbRows.size,2);assert.equal(queries,0);
 const r=await fetch(`http://127.0.0.1:${server.address().port}/api/photos`,{headers:{Authorization:'Bearer '+'g'.repeat(40)}});
 const listed=await r.json();assert.equal(listed.length,2);assert.match(listed[0].provenance.source_notice,/Synthetic planning/);
 const archiveResponse=await fetch(`http://127.0.0.1:${server.address().port}/api/archive?block=Block`,{headers:{Authorization:'Bearer '+'g'.repeat(40)}});
 const exported=new Zip(Buffer.from(await archiveResponse.arrayBuffer()));
 const notice=exported.readAsText('Read Me.txt');
 assert.match(notice,/do not verify the actual photo capture/);assert.match(notice,/Synthetic planning copy/);
 assert.match(notice,new RegExp(listed[0].provenance.zip_sha256));assert.match(notice,new RegExp(listed[0].provenance.review_sha256));
 const exportedBook=new Excel.Workbook();await exportedBook.xlsx.load(exported.readFile('Excel/Photo-register.xlsx'));
 const imagePath=exportedBook.worksheets[0].getCell('J2').text;assert.equal(sha(exported.readFile(imagePath)),listed[0].checksum||dbRows.get(listed[0].id).checksum);

 const one=(await prepare(f.zip,f.audit,f.review)).prepared[0];
 const conflicting={...one.photo,activity:'Changed'};const changedAudit=[...one.audit];changedAudit[3]='Changed';
 const img=(await new Zip(f.zip).getEntry(one.imagePath).getData()).toString('base64');
 const post=payload=>fetch(`http://127.0.0.1:${server.address().port}/import`,{method:'POST',headers:{'content-type':'application/json','x-import-token':process.env.IMPORT_TOKEN},body:JSON.stringify(payload)});
 assert.equal((await post({photo:conflicting,audit:changedAudit,provenance:one.provenance,image:img})).status,409);
 assert.equal((await post({photo:one.photo,audit:one.audit,provenance:{...one.provenance,issues:['review']},image:img})).status,400);
 assert.equal(dbRows.size,2);assert.equal(queries,0);
});
test('transient failures retry at most three times and stop',async t=>{
 const f=await fixture(t);let calls=0;
 const r=await run({...f,dryRun:false,url:'http://localhost/import',token:'x'.repeat(40)},{fetch:async()=>{calls++;throw Error('offline')},delay:async()=>{}});
 assert.equal(calls,3);assert.deepEqual(r,{prepared:2,imported:0,failed:1,failedRecord:'1',dryRun:false});
});

test('stored review, malformed and legacy records remain excluded',async()=>{
 const db=require('./db');
 const photo={id:'1-0',record_id:'1',block:'Block',site:'Site',activity:'Survey',target:'2025-01-02 10:00:00',filename:'one.png',ext:'png',checksum:'a'.repeat(64)};
 const audit=['1','Block','Site','Survey','2025-01-01 09:00:00','2025-01-02, 10:00:00','READY','-','',''];
 const good={selection:'selected',zip_sha256:'b'.repeat(64),audit_sha256:'c'.repeat(64),review_sha256:'d'.repeat(64),source_notice:'Planning copy',audit_match:'Matched',issues:[]};
 const make=p=>({...photo,payload_hash:fingerprint(photo,audit,p),audit_json:JSON.stringify(audit),provenance_json:JSON.stringify(p)});
 const rows=[make(good),make({...good,issues:['review']}),{...photo,provenance_json:null,audit_json:'{}',payload_hash:''}];
 const result=await db.records({query:async()=>[rows]});
 assert.equal(result.photos.length,1);assert.equal(result.photos[0].provenance.selection,'selected');
});
test('dry run rejects photo above conservative limit without sending',async t=>{
 const f=await fixture(t,{oversize:true});let sends=0;
 await assert.rejects(run({...f,dryRun:false,url:'http://localhost/import',token:'x'.repeat(40)},{fetch:()=>{sends++}}),/image size/);
 assert.equal(sends,0);assert.equal(MAX_IMAGE,5*1024*1024);
});

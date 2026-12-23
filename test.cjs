const test=require('node:test'),assert=require('node:assert/strict');
const {inspect,flag,similar}=require('./catalog');
const sharp=require('sharp'),Zip=require('adm-zip'),Excel=require('exceljs');
const app=require('./server'),fs=require('node:fs/promises');
test('invalid images, shared pixels and similarity',async()=>{
 await assert.rejects(inspect(Buffer.from('bad image')));
 const image=sharp({create:{width:100,height:100,channels:3,background:'#284087'}});
 const a=await inspect(await image.png().toBuffer()),b=await inspect(await image.png({compressionLevel:0}).toBuffer());
 assert.equal(a.pixels,b.pixels);assert(similar(a.thumb,b.thumb));
 const rows=[a,b].map((r,i)=>({...r,issues:[],record_id:i}));
 flag(rows,'pixels','Duplicate');assert(rows.every(r=>r.issues.length));
});
test('protected exports filter sites, keep original bytes and omit conflicts',async t=>{
 const dir=await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(),'rwhs-')),file=dir+'/1.png';
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const bytes=await sharp({create:{width:40,height:40,channels:3,background:'#345'}}).png().toBuffer();
 await fs.writeFile(file,bytes);
 const info=await inspect(bytes);
 const photos=['A','B','A','C'].map((site,i)=>({...info,site,file,id:String(i),record_id:String(i),filename:'photo.png',block:i===3?'Other':'Hurda',activity:'Survey',issues:i===2?['hold']:[]}));
 const key='a'.repeat(36),server=app({photos,audit:new Map()},key).listen(0,'127.0.0.1');
 await new Promise(ok=>server.once('listening',ok));t.after(()=>server.close());
 const base='http://127.0.0.1:'+server.address().port+'/api/';
 const headers={Authorization:'Bearer '+key};
 assert.equal((await fetch(base+'photos')).status,200);
 assert.equal((await fetch(base+'photos/2',{headers})).status,404);
 for(const [filter,count] of [['block=Hurda',2],['block=Hurda&site=A',1]]){
  const r=await fetch(base+'archive?'+filter,{headers});
  const z=new Zip(Buffer.from(await r.arrayBuffer())),book=new Excel.Workbook();
  await book.xlsx.load(z.readFile('Excel/Photo-register.xlsx'));
  assert.equal(book.worksheets[0].rowCount,count+1);
  assert.deepEqual(z.readFile(book.worksheets[0].getCell('J2').text),bytes);
 }
});
test('database importer rejects invalid keys and malformed images',async t=>{
 const previous=process.env.IMPORT_TOKEN;process.env.IMPORT_TOKEN='z'.repeat(40);
 t.after(()=>{if(previous===undefined)delete process.env.IMPORT_TOKEN;else process.env.IMPORT_TOKEN=previous});
 const db={execute:async()=>{throw Error('should not write')}};
 const server=app({photos:[],audit:new Map()},'a'.repeat(40),{pool:db}).listen(0,'127.0.0.1');
 await new Promise(ok=>server.once('listening',ok));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/import';
 const send=(token,body)=>fetch(url,{method:'POST',headers:{'content-type':'application/json','x-import-token':token},body:JSON.stringify(body)});
 assert.equal((await send('wrong',{})).status,401);
 assert.equal((await send('z'.repeat(40),{})).status,400);
});

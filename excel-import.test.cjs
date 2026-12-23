const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp'),Zip=require('adm-zip'),{createHash}=require('node:crypto');
const {importZip}=require('./zip-import');const {valid,fingerprint}=require('./policy');
test('matched Excel metadata and schedule survive import',async()=>{
 const image=await sharp({create:{width:8,height:8,channels:3,background:'#534'}}).png().toBuffer(),path='Hurda/Site/Desilting/REC42.png',z=new Zip();z.addFile(path,image);
 z.addFile('__manifest.json',Buffer.from(JSON.stringify({excelSha256:'a'.repeat(64),records:{[path]:{id:'42',block:'Hurda',site:'Site',activity:'Desilting',target:'2026-06-16 10:07:20',imageSha256:createHash('sha256').update(image).digest('hex')}}})));
 let saved;const photos=[],audit=new Map(),byId=new Map();const result=await importZip(z.toBuffer(),{pool:{execute:async(_,args)=>saved=args},photos,audit,byId,load:async()=>{throw Error('unexpected')}});
 assert.equal(result.added,1);assert.equal(photos[0].target,'2026-06-16 10:07:20');assert.equal(audit.get('42')[6],'EXCEL MATCHED');assert.equal(valid(photos[0],audit.get('42'),photos[0].provenance),true);assert.equal(saved[9],fingerprint(photos[0],audit.get('42'),photos[0].provenance));
});
test('Excel manifest does not accept a mismatched image',async()=>{
 const image=await sharp({create:{width:8,height:8,channels:3,background:'#123'}}).png().toBuffer(),path='Hurda/Site/Desilting/REC42.png',z=new Zip();z.addFile(path,image);z.addFile('__manifest.json',Buffer.from(JSON.stringify({excelSha256:'a'.repeat(64),records:{[path]:{id:'42',block:'Hurda',site:'Site',activity:'Desilting',target:'2026-06-16 10:07:20',imageSha256:'b'.repeat(64)}}})));
 const result=await importZip(z.toBuffer(),{pool:{execute:async()=>{throw Error('must not insert')}},photos:[],audit:new Map(),byId:new Map(),load:async()=>{}});assert.equal(result.added,0);assert.match(result.errors[0].error,/does not match/);
});

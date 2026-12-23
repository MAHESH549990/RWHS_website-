const {test}=require('node:test'), assert=require('node:assert/strict'), sharp=require('sharp'), Zip=require('adm-zip');
const {importZip}=require('./zip-import');
test('imports nested photos and skips existing IDs and exact pixel duplicates',async()=>{
 const image=await sharp({create:{width:9,height:9,channels:3,background:'#223344'}}).png().toBuffer();
 const other=await sharp({create:{width:9,height:9,channels:3,background:'#ff5544'}}).png().toBuffer();
 const zip=new Zip();zip.addFile('Hurda/Site/Activity/REC1.png',image);zip.addFile('Hurda/Site/Activity/REC2.png',other);zip.addFile('Hurda/Site/Activity/REC3.png',other);
 const existing={id:'1-0',record_id:'1',checksum:'unused'}, rows=[existing],byId=new Map([['1-0',existing]]),audit=new Map();let writes=0;
 const result=await importZip(zip.toBuffer(),{pool:{execute:async()=>{writes++}},photos:rows,audit,byId,load:async()=>image});
 assert.equal(result.added,1);assert.equal(result.skippedId,1);assert.equal(result.skippedDuplicate,1);assert.equal(writes,1);assert.equal(audit.get('2')[6],'NOT REVIEWED');
});
test('rejects ZIP with unsafe image path',async()=>{const zip=new Zip();zip.addFile('single.png',Buffer.from('a'));await assert.rejects(importZip(zip.toBuffer(),{pool:{},photos:[],audit:new Map(),byId:new Map(),load:()=>{}}),/Invalid image path/)});

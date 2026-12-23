const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp'),Zip=require('adm-zip');
const app=require('./server'), {simpleName}=require('./archive');
const sample={block:'Hurda',site:'AMRATIYA - BALAJI TALAB',activity:'Filter Media Pouring - Boulder',record_id:'4089',id:'4089-0',ext:'jpeg',filename:'REC4089.jpg',issues:[]};
test('simple ZIP name uses location, activity, RWHS and supplied Excel schedule',()=>{
 assert.equal(simpleName(sample,new Map(),new Set()),'Hurda/AMRATIYA - BALAJI TALAB/Hurda_AMRATIYA_BALAJI_TALAB_Filter_Media_Pouring_Boulder_RWHS_3_20260616_135916.jpg');
 const fallback=simpleName({...sample,record_id:'4518'},new Map(),new Set());assert.match(fallback,/_REC4518\.jpg$/);
});
test('simple ZIP preserves photo bytes and has block/site folders only',async t=>{
 const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#123456'}}).jpeg().toBuffer();
 const row={...sample};const server=app({photos:[row],audit:new Map()},null,{load:async()=>bytes}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/archive?format=simple&block=Hurda');assert.equal(response.status,200);
 const zip=new Zip(Buffer.from(await response.arrayBuffer())),entries=zip.getEntries().filter(e=>!e.isDirectory);assert.equal(entries.length,1);assert.equal(entries[0].entryName.split('/').length,3);assert.match(entries[0].entryName,/_RWHS_3_20260616_135916\.jpg$/);assert.deepEqual(entries[0].getData(),bytes);
});
test('colliding descriptive names keep both files with record ID suffix',()=>{const used=new Set();const name=simpleName(sample,new Map(),used);const second=simpleName(sample,new Map(),used);assert.notEqual(name,second);assert.match(second,/_REC4089\.jpg$/)});

const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp'),app=require('./server');
test('existing photos are checked in small authenticated batches',async t=>{
 const old=process.env.IMPORT_TOKEN;process.env.IMPORT_TOKEN='x'.repeat(40);t.after(()=>{if(old===undefined)delete process.env.IMPORT_TOKEN;else process.env.IMPORT_TOKEN=old});
 const img=await sharp({create:{width:6,height:6,channels:3,background:'#378'}}).jpeg().toBuffer();
 const photos=Array.from({length:25},(_,i)=>({id:String(i)+'-0',record_id:String(i),block:'B',site:'S',activity:'A',target:'',issues:[]}));
 const server=app({photos,audit:new Map()},null,{pool:{},load:async()=>img}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());const url='http://127.0.0.1:'+server.address().port+'/import-prepare';
 assert.equal((await fetch(url,{method:'POST',headers:{'x-import-token':'bad'}})).status,401);
 for(const expected of [12,24,25]){const res=await fetch(url,{method:'POST',headers:{'x-import-token':process.env.IMPORT_TOKEN}});assert.equal(res.status,200);const out=await res.json();assert.equal(out.done,expected);assert.equal(out.complete,expected===25);}
});

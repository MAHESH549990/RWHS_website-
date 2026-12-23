const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp'),Zip=require('adm-zip'),app=require('./server');
test('site filter combines source and ZIP folder variants',async t=>{
 const image=await sharp({create:{width:8,height:8,channels:3,background:'#345'}}).jpeg().toBuffer();
 const common={block:'Hurda',activity:'Desilting',ext:'jpeg',issues:[],filename:'x.jpg',target:'Not provided'};
 const photos=[{...common,record_id:'3291',id:'3291-0',site:'HURDA - INFRONT OF ZINC COLONY _2'},{...common,record_id:'1942',id:'1942-0',site:'HURDA - INFRONT OF ZINC COLONY #2'}];
 const server=app({photos,audit:new Map()},null,{load:async()=>image}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());const base='http://127.0.0.1:'+server.address().port;
 const result=await(await fetch(base+'/api/photos')).json();assert.deepEqual(result.map(r=>r.site),[photos[1].site,photos[1].site]);
 const query=new URLSearchParams({format:'simple',site:photos[1].site});const response=await fetch(base+'/api/archive?'+query);assert.equal(response.status,200);const zip=new Zip(Buffer.from(await response.arrayBuffer()));assert.equal(zip.getEntries().filter(x=>!x.isDirectory).length,2);
});

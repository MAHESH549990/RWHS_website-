const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
test('gallery renders photos after data loads',async()=>{
 class Element{constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.selectedIndex=0;this.textContent='';this.isConnected=true;this.hidden=false} append(...nodes){this.children.push(...nodes)} replaceChildren(...nodes){this.children=[...nodes]} add(node){this.children.push(node)}}
 const ids=['message','block','site','activity','blockZip','siteZip','download','simpleZip','photos','count','empty','reset'], elements=Object.fromEntries(ids.map(id=>[id,new Element()]));
 const document={querySelector:s=>elements[s.slice(1)],createElement:tag=>new Element(tag),createTextNode:text=>({text})};
 const row={id:'42-0',record_id:'42',block:'Hurda',site:'Site',activity:'Desilting',target:'Not provided'};
 const context={document,window:{},URLSearchParams,URL,Option:function(text,value){this.text=text;this.value=value},setTimeout,fetch:async()=>({ok:true,json:async()=>[row]})};
 vm.runInNewContext(fs.readFileSync('client.js','utf8'),context);await new Promise(resolve=>setTimeout(resolve,50));
 assert.equal(elements.message.textContent,'');assert.equal(elements.count.textContent,'1 photo');assert.equal(elements.photos.children.length,1);assert.equal(elements.photos.children[0].children[0].children[0].src,'/api/photos/42-0');
});

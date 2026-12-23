const Excel=require('exceljs');
const fs=require('node:fs');
const {pipeline}=require('node:stream/promises');
const {Readable}=require('node:stream');
const {ZipFile}=require('yazl');
const {catalog,verified}=require('./catalog');

async function review(data,block,output){
 const rows=data.rows.filter(r=>!block||r.block===block).sort((a,b)=>a.target.localeCompare(b.target)||Number(a.record_id)-Number(b.record_id));
 if(!rows.length)throw Error('Block not found');
 const photos=data.photos.filter(r=>(!block||r.block===block)&&r.issues.length);
 const book=new Excel.Workbook();
 const register=book.addWorksheet('Sequence',{views:[{state:'frozen',ySplit:1,xSplit:1}]});
 const issues=book.addWorksheet('Excluded',{views:[{state:'frozen',ySplit:1,xSplit:1}]});
 const zip=new ZipFile();
 const paths=new Map();
 for(const p of photos){
  const category=p.issues.some(s=>s.startsWith('Duplicate pixels'))?'Duplicates':
    p.issues.some(s=>/^(Similar|Shared)/.test(s))?'Check similarity':'Other flags';
  const entry='Photos/'+category+'/'+p.id+'.'+p.ext;
  if(!paths.has(p.record_id))paths.set(p.record_id,[]);
  paths.get(p.record_id).push(entry);
  zip.addReadStreamLazy(entry,{compress:false},cb=>verified(p).then(b=>cb(null,Readable.from([b])),cb));
 }
 for(const sheet of [register,issues]){
  sheet.columns=['Record ID','Block','Site','Activity','Planned date and time','Original recorded time','Decision','Reason','Review ZIP paths','Source URL','Render URL'].map((header,i)=>({header,width:[14,18,40,36,28,28,16,85,48,60,60][i]}));
  sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
  sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF164764'}};
  sheet.autoFilter='A1:K1';
 }
 for(const r of rows){
  const values=[r.id,r.block,r.site,r.activity,r.target,data.audit.get(r.id)?.[4],r.issues.length?'Excluded':'Eligible',r.issues.join(' | '),paths.get(r.id)?.join(' | '),r.source,r.render];
  register.addRow(values);
  if(r.issues.length)issues.addRow(values);
 }
 zip.addBuffer(Buffer.from(await book.xlsx.writeBuffer()),'Excel/Review.xlsx');
 zip.addBuffer(Buffer.from('Private review only. All copies of duplicate groups are excluded. Similarity and schedule flags need human review. Missing or unreadable photos have no ZIP path. Planned dates do not certify capture time.\n'),'Read Me.txt');
 if(data.unmatched.length)zip.addBuffer(Buffer.from(data.unmatched.join('\n')),'Unmapped files.txt');
 zip.on('error',err=>zip.outputStream.destroy(err));
 const done=pipeline(zip.outputStream,fs.createWriteStream(output,{flags:'wx'}));
 zip.end();await done;
}
if(require.main===module)catalog(process.env.DATA_DIR||'data').then(d=>review(d,process.argv[2],process.argv[3]||'Review.zip')).catch(err=>{console.error(err);process.exitCode=1});
module.exports=review;

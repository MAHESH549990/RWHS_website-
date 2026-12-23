const Excel = require('exceljs');
const {Readable} = require('node:stream');
const {ZipFile} = require('yazl');
const {NOTICE} = require('./policy');
const filenameMetadata = require('./hurda-filename-metadata.json');
const {siteLabel,key:labelKey}=require('./site-label');

const fields = ['RECORD_ID','BLOCK','SITE','ACTIVITY','ORIGINAL_RECORDED_TIME','TARGET_DATETIME','CONVERSION_STATUS','METHOD_USED','ERROR_DETAILS','ZIP_OUTPUT_PATH'];
async function readAudit(file) {
  const audit = new Map();
  if (!file) return audit;
  const book = new Excel.Workbook();
  await book.xlsx.readFile(file);
  const sheet = book.getWorksheet('Audit_Report');
  if (!sheet || fields.some((name,i)=>sheet.getRow(1).getCell(i+1).text !== name))
    throw Error('Unexpected Audit_Report headers');
  sheet.eachRow((row,n)=>{
    if(n===1) return;
    const values=fields.map((_,i)=>row.getCell(i+1).text);
    if(!values[0] || audit.has(values[0])) throw Error('Missing or duplicate audit ID at row '+n);
    audit.set(values[0],values);
  });
  return audit;
}
function clean(value) {
  const name=Array.from(String(value).normalize().replace(/[^\p{L}\p{M}\p{N} ._-]/gu,'_')).slice(0,45).join('').replace(/^[. ]+|[. ]+$/g,'');
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)?'_'+name:name||'Unknown';
}
async function sendArchive(res,rows,audit,loadImage) {
  const book=new Excel.Workbook();
  const sheet=book.addWorksheet('Photo register',{views:[{state:'frozen',ySplit:1}]});
  sheet.columns=[...fields,'UPLOAD_NAME','AUDIT_MATCH'].map((header,i)=>({
    header,width:[16,22,44,28,30,26,25,22,46,78,34,20][i]
  }));
  sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
  sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF254C88'}};
  sheet.autoFilter='A1:L1';
  
  const entries=rows.map((row,index)=>{
    const {block,site,activity,record_id:id,filename}=row;
    const folder=['Photos',clean(block),clean(site)].join('/');
    const entry=folder+'/'+String(index+1).padStart(5,'0')+'_'+id+'_'+clean(activity)+'.'+row.ext;
    const source=audit.get(id);
    const match=source && [block,site,activity].every((v,i)=>source[i+1].trim().toLowerCase()===v.trim().toLowerCase());
    sheet.addRow([id,block,site,activity,...(match?source.slice(4,9):['','','','','']),entry,filename,
      match?'Matched':source?'Check labels':!id?'No record ID':audit.size?'ID missing':'No audit loaded']);
    return {entry,row};
  });
  const workbook=Buffer.from(await book.xlsx.writeBuffer());
  const zip=new ZipFile();
  res.attachment('RWHS.zip');
  zip.on('error',()=>res.destroy());
  zip.outputStream.on('error',()=>res.destroy()).pipe(res);
  zip.addBuffer(workbook,'Excel/Photo-register.xlsx',{compress:false});
  const origins=[...new Map(rows.filter(r=>r.provenance).map(r=>[r.provenance.zip_sha256,r.provenance])).values()];
  zip.addBuffer(Buffer.from(NOTICE+'\nPhotos are unchanged from their import. Verify against original records.\n\n'+origins.map(p=>'ZIP SHA-256: '+p.zip_sha256+'\nAudit workbook SHA-256: '+(p.audit_sha256||'Not provided')+'\nReview ZIP SHA-256: '+(p.review_sha256||'Not provided')+'\nSource notice:\n'+p.source_notice).join('\n\n')+'\n'),'Read Me.txt');
  for(const {entry,row} of entries) {
    zip.addReadStreamLazy(entry,{compress:false},done=>{
      if(res.destroyed) return done(Error('Download cancelled'));
      loadImage(row.id).then(bytes=>done(null,Readable.from([bytes])),done);
    });
  }
  zip.end();
}

function filenamePart(value) {
  const text=String(value||'').normalize('NFKC').trim().replace(/[^\p{L}\p{M}\p{N}]+/gu,'_').replace(/^_+|_+$/g,'').slice(0,55);
  return text || 'Unknown';
}
function simpleName(row,audit,used) {
  const norm=v=>String(v||'').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
  const meta=filenameMetadata[row.record_id];
  const matches=meta&&['block','site','activity'].every(k=>labelKey(meta[k])===labelKey(row[k]));
  const source=audit.get(row.record_id);
  const sourceMatches=source&&['block','site','activity'].every((k,i)=>norm(source[i+1])===norm(row[k]));
  const timestamp=matches?meta.recordedAt:(sourceMatches?source[4]:'');
  const m=String(timestamp||'').match(/^(\d{4})-(\d{2})-(\d{2})[ T,]+(\d{2}):(\d{2}):(\d{2})$/);
  const parts=[filenamePart(row.block),filenamePart(siteLabel(row)),filenamePart(row.activity)];
  if(matches&&/^\d+$/.test(String(meta.shaft||'')))parts.push('RWHS',String(meta.shaft));
  if(m)parts.push(m[1]+m[2]+m[3],m[4]+m[5]+m[6]);else parts.push('REC'+row.record_id);
  const folder=clean(row.block)+'/'+clean(siteLabel(row)), ext=row.ext==='jpeg'?'jpg':row.ext;
  let entry=folder+'/'+parts.join('_')+'.'+ext;
  if(used.has(entry.toLowerCase()))entry=folder+'/'+parts.join('_')+'_REC'+row.record_id+'.'+ext;
  if(used.has(entry.toLowerCase()))throw Error('Duplicate ZIP filename');
  used.add(entry.toLowerCase());return entry;
}
async function sendSimpleArchive(res,rows,audit,loadImage){
  const used=new Set(), entries=rows.map(row=>({row,entry:simpleName(row,audit,used)}));
  const zip=new ZipFile();res.attachment('RWHS-All-Photos-Simple.zip');
  zip.on('error',()=>res.destroy());zip.outputStream.on('error',()=>res.destroy()).pipe(res);
  for(const {entry,row} of entries)zip.addReadStreamLazy(entry,{compress:false},done=>{
    if(res.destroyed)return done(Error('Download cancelled'));
    loadImage(row.id).then(bytes=>done(null,Readable.from([bytes])),done);
  });
  zip.end();
}
module.exports={readAudit,sendArchive,sendSimpleArchive,simpleName};

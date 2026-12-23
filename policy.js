'use strict';
const crypto=require('node:crypto');
const MAX_IMAGE=5*1024*1024;
const MAX_META=64*1024;
const NOTICE='Planned dates and times are scheduling information. They do not verify the actual photo capture or work date.';
const norm=s=>String(s).replace(/\s+/g,' ').trim();
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function valid(photo,audit,provenance){
 if(!photo||!Array.isArray(audit)||audit.length!==10||audit.some(x=>typeof x!=='string')||!provenance)return false;
 if(!/^\d{1,20}$/.test(photo.record_id)||photo.id!==photo.record_id+'-0'||!['jpeg','png','webp'].includes(photo.ext)||!/^([0-9a-f]{64})$/.test(photo.checksum||''))return false;
 if(['block','site','activity','target','filename'].some(k=>typeof photo[k]!=='string'||!photo[k]||photo[k].length>150))return false;
 if(provenance.selection==='excel-matched-zip') return /^[0-9a-f]{64}$/.test(provenance.zip_sha256||'') && /^[0-9a-f]{64}$/.test(provenance.audit_sha256||'') && provenance.source_notice==='Metadata matched to the supplied Excel; time is a schedule and not verified capture time.' && audit[0]===photo.record_id && audit[1]===photo.block && audit[2]===photo.site && audit[3]===photo.activity && audit[6]==='EXCEL MATCHED' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(photo.target) && audit[5]===photo.target;
 if(provenance.selection==='direct-zip') return provenance.source_notice==='Photo uploaded from a ZIP batch; scheduling and review not verified.' && /^[0-9a-f]{64}$/.test(provenance.zip_sha256||'') && audit[0]===photo.record_id && audit[1]===photo.block && audit[2]===photo.site && audit[3]===photo.activity && audit[6]==='NOT REVIEWED' && photo.target==='Not provided';
 if(provenance.selection!=='selected' || !/^[0-9a-f]{64}$/.test(provenance.zip_sha256||'') || !/^[0-9a-f]{64}$/.test(provenance.audit_sha256||'') || !/^[0-9a-f]{64}$/.test(provenance.review_sha256||'') || typeof provenance.source_notice!=='string' || !provenance.source_notice.trim() || Buffer.byteLength(provenance.source_notice)>8192)return false;
 if(provenance.audit_match!=='Matched'||provenance.issues?.length!==0)return false;
 if(norm(audit[0])!==photo.record_id||norm(audit[1])!==photo.block||norm(audit[2])!==photo.site||norm(audit[3])!==photo.activity||norm(audit[5]).replace(',','')!==photo.target||norm(audit[6])!=='READY')return false;
 return Buffer.byteLength(JSON.stringify({photo,audit,provenance}),'utf8')<=MAX_META;
}
function fingerprint(photo,audit,provenance){return sha(Buffer.from(JSON.stringify([photo.id,photo.record_id,photo.block,photo.site,photo.activity,photo.target,photo.filename,photo.ext,photo.checksum,audit,provenance.selection,provenance.zip_sha256,provenance.audit_sha256,provenance.review_sha256,provenance.source_notice,provenance.audit_match,provenance.issues])));}
module.exports={MAX_IMAGE,MAX_META,NOTICE,sha,valid,fingerprint};

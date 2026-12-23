'use strict';
const metadata=require('./hurda-filename-metadata.json');
const key=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function siteLabel(row){
 const meta=metadata[row.record_id];
 return meta&&key(meta.block)===key(row.block)&&key(meta.site)===key(row.site)?meta.site:row.site;
}
module.exports={siteLabel,key};

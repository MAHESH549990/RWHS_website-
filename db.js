const mysql=require('mysql2/promise');
const {sha,valid,fingerprint}=require('./policy');
async function openDatabase(){
 const pool=mysql.createPool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT||4000),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME||'test',ssl:{rejectUnauthorized:true},connectionLimit:3});
 await pool.execute(`CREATE TABLE IF NOT EXISTS rwhs_gallery_v2 (id VARCHAR(32) PRIMARY KEY, record_id VARCHAR(20) NOT NULL UNIQUE, block VARCHAR(150) NOT NULL, site VARCHAR(200) NOT NULL, activity VARCHAR(200) NOT NULL, target VARCHAR(40) NOT NULL, filename VARCHAR(255) NOT NULL, ext VARCHAR(8) NOT NULL, checksum CHAR(64) NOT NULL, payload_hash CHAR(64) NOT NULL, audit_json TEXT NOT NULL, provenance_json TEXT NOT NULL, bytes MEDIUMBLOB NOT NULL)`);
 return pool;
}
async function records(pool){
 const [rows]=await pool.query('SELECT id,record_id,block,site,activity,target,filename,ext,checksum,payload_hash,audit_json,provenance_json FROM rwhs_gallery_v2 ORDER BY target,record_id');
 const audit=new Map(),photos=[];
 for(const row of rows){
  try{const a=JSON.parse(row.audit_json),p=JSON.parse(row.provenance_json);delete row.audit_json;delete row.provenance_json;
   if(!valid(row,a,p)||fingerprint(row,a,p)!==row.payload_hash)continue;
   delete row.payload_hash;
   row.provenance=p;row.issues=[];audit.set(row.record_id,a);photos.push(row);
  }catch{/* Invalid or legacy records remain excluded. */}
 }
 return {photos,audit};
}
async function bytes(pool,row){
 const [found]=await pool.execute('SELECT bytes FROM rwhs_gallery_v2 WHERE id=?',[row.id]);
 if(!found.length||sha(found[0].bytes)!==row.checksum)throw Error('Photo missing or checksum mismatch');
 return found[0].bytes;
}
module.exports={openDatabase,records,bytes};

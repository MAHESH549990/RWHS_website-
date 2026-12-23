const {test}=require('node:test');
const assert=require('node:assert/strict');
const {activityLabel,siteLabel}=require('./site-label');
test('Excel activity is used for matching site and block',()=>{
 const row={record_id:'3291',block:'Hurda',site:'HURDA - INFRONT OF ZINC COLONY _2',activity:'De-silting'};
 assert.equal(activityLabel(row),'Desilting');
 assert.equal(siteLabel(row),'HURDA - INFRONT OF ZINC COLONY #2');
});
test('mismatched site does not inherit Excel activity',()=>{
 assert.equal(activityLabel({record_id:'3291',block:'Hurda',site:'Other site',activity:'Sampling'}),'Sampling');
});
test('unmapped activity labels are trimmed',()=>{
 assert.equal(activityLabel({record_id:'99999999',block:'Other',site:'Other',activity:'  De silting  '}),'Desilting');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floorHalfHour, guideWindow, progressPercent, programmeProgress, formatMinutes, scopedProfile } from '../src/lib/uiLayout.ts';
import { directionScore } from '../src/lib/spatialNavigation.ts';

const p=(start,stop,title)=>({channelId:'demo',start,stop,title});
test('EPG clips programmes to visible window and hides invalid or disjoint ones',()=>{
  const rows=guideWindow([p(0,120,'before'),p(80,140,'left'),p(140,180,'middle'),p(180,250,'right'),p(500,600,'future'),p(160,150,'invalid')],120,200);
  assert.deepEqual(rows.map(x=>[x.programme.title,x.left,x.width]),[['left',0,25],['middle',25,50],['right',75,25]]);
  assert.deepEqual(guideWindow([p(0,100,'x')],200,100),[]);
});
test('EPG half-hour rounding and percentages are bounded',()=>{
  const timestamp=Date.UTC(2027,0,1,21,18,37);
  assert.equal(floorHalfHour(timestamp),Date.UTC(2027,0,1,21,0));
  assert.equal(programmeProgress(p(100,200,'demo'),150),50);
  assert.equal(programmeProgress(p(100,200,'demo'),210),100);
  assert.equal(progressPercent(-10,100),0);
  assert.equal(progressPercent(10,0),0);
});
test('resume time is readable and respects fractional minutes',()=>{
  assert.equal(formatMinutes(61),'2 min');assert.equal(formatMinutes(4440),'1h 14 min');assert.equal(formatMinutes(Infinity),'0 min');
});
test('library and history stay scoped to active profile',()=>{
  const list=[{profileId:'a',id:1},{profileId:'b',id:2},{profileId:'a',id:3}];
  assert.deepEqual(scopedProfile(list,'a').map(x=>x.id),[1,3]);
});
test('remote focus favors aligned control and refuses the opposite direction',()=>{
  const origin={left:100,top:100,width:40,height:40}, right={left:165,top:100,width:40,height:40}, diagonal={left:150,top:230,width:40,height:40}, left={left:30,top:100,width:40,height:40};
  assert.ok(directionScore(origin,right,'ArrowRight')<directionScore(origin,diagonal,'ArrowRight'));
  assert.equal(directionScore(origin,left,'ArrowRight'),Infinity);
  assert.equal(directionScore(origin,right,'ArrowLeft'),Infinity);
});

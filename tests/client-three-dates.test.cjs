const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../src/model.js');
const project={id:'navistar',website:'https://navistar.su/',currentMonth:'2026-10'};
const row=(id,yandex,google=yandex)=>({id,query:'Запрос '+id,direction:'Группа',...(yandex!==undefined?{yandex}:{}),...(google!==undefined?{google}:{})});
const snapshot=(date,rows,patch={})=>({date,region:'Сургут',device:'Смартфоны',sourceKey:'topvisor:test',sourceLabel:'Топвизор',
  engines:Object.fromEntries(M.ENGINES.map(engine=>[engine,{provider:'topvisor',mode:'live',depth:30,rankBasis:'organic',region:'Сургут',device:2,language:'ru',...patch}])),rows});
const rankings=()=>({
  start:snapshot('2026-03-09',[row('a',3)],{device:0}),
  before:snapshot('2026-09-27',[row('a',8),row('b',null),row('error',7)]),
  reference:snapshot('2026-10-19',[row('a',1),row('b',1),row('error',6)]),
  after:snapshot('2026-10-28',[row('a',4),row('b'),{...row('error',5,undefined),failedEngines:['google']},row('new',2)]),
  pending:false,notes:[],presentation:{comparison:'previous_month',missingRank:101},
  cohorts:[{id:'october-pages',label:'Обновлённые страницы',queryIds:['b','new']}]
});
// Passing undefined explicitly uses the default parameter, so remove the failed value.
const fixture=()=>{const value=rankings();delete value.after.rows[2].google;return value;};
const report=value=>({projectId:'navistar',month:'2026-10',status:'in_progress',intro:[],conclusions:[],rankings:value,traffic:null,works:[]});

test('Client presentation uses start, previous calendar month and current date while retaining reference data',()=>{
  const source=fixture(),original=structuredClone(source),view=M.rankingsView(source);
  assert.deepEqual([view.start.date,view.before.date,view.after.date],['2026-03-09','2026-09-27','2026-10-28']);
  assert.equal(view.reference.date,'2026-10-19');
  const first=view.rows.find(row=>row.id==='a');
  assert.equal(first.yandex.start,3);assert.equal(first.yandex.before,8);assert.equal(first.yandex.after,4);
  assert.equal(first.yandex.change.kind,'up');
  assert.deepEqual(source,original);
  delete source.presentation;
  assert.equal(M.rankingsView(source).before.date,'2026-10-19');
});

test('101 is only a display value and never creates a recorded rank or historical improvement',()=>{
  const source=fixture(),view=M.rankingsView(source),fresh=view.rows.find(row=>row.id==='new'),missing=view.rows.find(row=>row.id==='b');
  for(const value of [undefined,null,'—','--',''])assert.equal(M.displayRank(value),101);
  assert.equal(M.displayRank(1),1);assert.equal(M.displayRank(101),101);
  assert.equal(fresh.yandex.start,undefined);assert.equal(fresh.yandex.before,undefined);assert.equal(fresh.yandex.change.kind,'new');
  assert.equal(missing.yandex.before,null);assert.equal(missing.yandex.after,undefined);
  assert.equal(view.rows.find(row=>row.id==='error').google.error,true);
  assert.ok(!Object.hasOwn(source.after.rows[2],'google'));
  assert.equal(view.stats.yandex.movement.up,2);assert.equal(view.stats.google.movement.up,1);
  assert.deepEqual(view.snapshotCounts.yandex.before,{total:4,measured:3,top3:0,top10:2});
  assert.deepEqual(view.snapshotCounts.yandex.after,{total:4,measured:3,top3:1,top10:3});
  assert.deepEqual(view.snapshotCounts.google.after,{total:4,measured:2,top3:1,top10:2});
});

test('Full period counts follow the fixed scope and retain unknowns outside ranked totals',()=>{
  const view=M.rankingsView(fixture(),{cohort:'october-pages'});
  assert.deepEqual(view.rows.map(row=>row.id),['b','new']);
  assert.deepEqual(view.snapshotCounts.yandex.before,{total:2,measured:1,top3:0,top10:0});
  assert.deepEqual(view.snapshotCounts.yandex.after,{total:2,measured:1,top3:1,top10:1});
  assert.equal(view.stats.yandex.newCount,1);
  assert.equal(view.stats.yandex.movement.up,0);
});

test('The KPI summary includes newly tracked queries in the baseline total without inventing ranks',()=>{
  const source=fixture();
  source.before=snapshot('2026-09-27',[row('a',8,7),row('september-only',2,3)]);
  source.presentation.kpiSummary='current_queries';
  const summary=M.rankingsSummary(source);
  assert.deepEqual(summary.counts.yandex.before,{total:3,measured:1,top3:0,top10:1});
  assert.deepEqual(summary.counts.yandex.after,{total:3,measured:3,top3:1,top10:3});
  assert.deepEqual(summary.counts.google.after,{total:2,measured:2,top3:1,top10:2});
  const table=M.rankingsView(source);
  assert.equal(table.before.date,summary.before.date);
  assert.equal(table.rows.find(r=>r.id==='new').yandex.before,undefined);
  assert.equal(M.displayRank(table.rows.find(r=>r.id==='new').yandex.before),101);
  assert.deepEqual(M.rankDisplayChange(undefined,2),{kind:'new',amount:null});
});

test('Display deltas can use the conditional rank on either date',()=>{
  assert.deepEqual(M.rankDisplayChange(undefined,7,101),{kind:'up',amount:94,conditionalRank:101});
  assert.deepEqual(M.rankDisplayChange(null,7,101),{kind:'up',amount:94,conditionalRank:101});
  assert.deepEqual(M.rankDisplayChange(7,null,101),{kind:'down',amount:94,conditionalRank:101});
  assert.deepEqual(M.rankDisplayChange(7,undefined,101),{kind:'down',amount:94,conditionalRank:101});
  assert.deepEqual(M.rankDisplayChange(undefined,null,101),{kind:'same',amount:0,conditionalRank:101});
  assert.deepEqual(M.rankDisplayChange(10,7,101),{kind:'up',amount:3});
});

test('Changing presentation does not bypass incompatible historical settings',()=>{
  const source=fixture();source.before.engines.yandex.mode='xml';source.before.engines.google.device=0;
  const view=M.rankingsView(source);
  for(const engine of M.ENGINES){
    assert.equal(view.comparisons[engine].comparable,false);
    assert.equal(view.stats[engine].top10.before,null);
    assert.equal(view.rows[0][engine].change.kind,'no_data');
    assert.equal(view.snapshotCounts[engine].before.top10,2);
  }
});

test('Presentation validation requires three real dates and public projection only keeps supported settings',async()=>{
  const source=fixture();assert.deepEqual(M.validateData({project,reports:[report(source)]}),[]);
  for(const mutate of [r=>r.presentation.missingRank=1,r=>r.presentation.comparison='chosen-best-date',r=>r.start=null,r=>r.before=null]){
    const changed=structuredClone(source);mutate(changed);
    assert.ok(M.validateData({project,reports:[report(changed)]}).length);
  }
  const {publicData}=await import('../scripts/build.mjs');
  source.presentation.privateSource='PRIVATE_TEST_VALUE';
  source.notes=['INTERNAL_MEASUREMENT_NOTE'];
  const projected=publicData({project,reports:[report(source)]});
  assert.deepEqual(projected.reports[0].rankings.presentation,{comparison:'previous_month',missingRank:101});
  assert.ok(!JSON.stringify(projected).includes('PRIVATE_TEST_VALUE'));
  assert.ok(!JSON.stringify(projected).includes('INTERNAL_MEASUREMENT_NOTE'));
  assert.ok(!Object.hasOwn(projected.reports[0].rankings,'reference'));
  assert.ok(!Object.hasOwn(projected.reports[0].rankings,'notes'));
  assert.equal(source.reference.date,'2026-10-19');assert.deepEqual(source.notes,['INTERNAL_MEASUREMENT_NOTE']);
  assert.ok(!Object.hasOwn(projected.reports[0].rankings.after.rows[2],'google'));
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/model.js');
const root = path.resolve(__dirname,'..');
const project = {id:'navistar',name:'Навистар',website:'https://navistar.su/',currentMonth:'2026-10'};
const meta = (provider,depth=30,extra={}) => ({provider,mode:'live',depth,rankBasis:'organic',region:'Сургут',device:2,language:'ru',...extra});
const snapshot = (date,provider,rows) => ({date,region:'Сургут',device:'Смартфоны',sourceKey:provider+':test',sourceLabel:provider,engines:{yandex:meta(provider,date==='2026-10-19'?10:30),google:meta(provider)},rows});
const row = (id,yandex,google=yandex) => ({id,query:'Запрос '+id,direction:'Группа',...(yandex!==undefined?{yandex}:{}),...(google!==undefined?{google}:{})});
const rankingFixture = () => ({
  start:snapshot('2026-03-09','topvisor',[row('a')]),
  before:snapshot('2026-09-27','topvisor',[row('a',1)]),
  reference:snapshot('2026-10-19','topvisor',[row('a',null),row('b',4),row('c',2),row('d',9),row('e',null),row('error',5)]),
  after:snapshot('2026-10-28','xmlstock',[row('a',18),row('b',3),row('c',null),row('d',9),row('e',null),row('error'),row('new',6)]),
  cohorts:[{id:'october-pages',label:'Обновлённые в октябре страницы',queryIds:['a','b','new']}],pending:false,notes:[]
});
const report = (rankings=null,traffic=null) => ({projectId:'navistar',month:'2026-10',status:'in_progress',intro:[],conclusions:[],rankings,traffic,works:[]});

test('Same organic profile compares across providers while preserving original history',()=>{
  const rankings=rankingFixture(), view=M.rankingsView(rankings);
  assert.equal(view.before.date,'2026-10-19');assert.equal(view.reference,rankings.reference);
  assert.equal(view.history.before.date,'2026-09-27');assert.equal(view.history.before.rows[0].yandex,1);
  assert.ok(!Object.hasOwn(view.history.start.rows[0],'yandex'));
  assert.equal(view.comparisons.yandex.type,'provider_changed');assert.equal(view.comparisons.yandex.commonDepth,10);
  assert.equal(view.comparisons.google.commonDepth,30);assert.equal(view.metaMatch,true);
  assert.match(view.comparisons.yandex.reason,/ориентировочное/);
  assert.equal(M.comparisonSettings(rankings.reference,structuredClone(rankings.reference),'yandex').type,'same_provider');
});

test('Device, city, language, mode and unknown profile changes never produce growth',()=>{
  for(const patch of [{device:0},{region:'Москва'},{language:'en'},{mode:'xml'}]){
    const rankings=rankingFixture();Object.assign(rankings.after.engines.yandex,patch);
    const view=M.rankingsView(rankings);
    assert.equal(view.comparisons.yandex.type,'incompatible');assert.equal(view.stats.yandex.comparable,false);
    assert.equal(view.stats.yandex.top10.before,null);assert.equal(view.rows.find(r=>r.id==='b').yandex.change.kind,'no_data');
  }
  const rankings=rankingFixture();delete rankings.reference.engines.yandex.mode;
  assert.equal(M.rankingsView(rankings).comparisons.yandex.comparable,false);
});

test('Comparison censors ranks at common depth without inventing improvement or exact stability',()=>{
  const view=M.rankingsView(rankingFixture());
  assert.equal(view.rows.find(r=>r.id==='a').yandex.after,18);
  assert.equal(view.rows.find(r=>r.id==='a').yandex.change.kind,'outside');
  assert.equal(view.rows.find(r=>r.id==='a').google.change.kind,'appeared');
  assert.equal(view.rows.find(r=>r.id==='c').yandex.change.kind,'lost');
  assert.deepEqual(view.stats.yandex.movement,{up:1,down:1,same:1,outside:2});
  assert.equal(view.stats.yandex.top30.before,null);assert.equal(view.stats.yandex.currentTop30,4);
  assert.deepEqual(view.stats.yandex.top10,{before:3,after:2});
  assert.equal(view.stats.yandex.total,5);assert.equal(view.stats.yandex.currentTotal,6);
});

test('Missing errors and newly tracked queries stay distinct from successful absence',()=>{
  const view=M.rankingsView(rankingFixture());
  const missing=view.rows.find(r=>r.id==='error'), added=view.rows.find(r=>r.id==='new');
  assert.equal(missing.yandex.after,undefined);assert.equal(missing.yandex.change.kind,'no_data');
  assert.equal(added.isNew,true);assert.equal(added.yandex.before,undefined);assert.equal(added.yandex.change.kind,'new');
  assert.equal(view.stats.yandex.newCount,1);assert.equal(view.stats.yandex.missingCount,1);
  assert.equal(view.rows.find(r=>r.id==='e').yandex.after,null);
});

test('Processed collection failures remain explicit missing values and do not distort paired KPIs',()=>{
  const rankings=rankingFixture();
  rankings.after.rows.find(r=>r.id==='error').failedEngines=['google'];
  const view=M.rankingsView(rankings), failed=view.rows.find(r=>r.id==='error');
  assert.equal(failed.google.error,true);assert.equal(failed.google.after,undefined);
  assert.equal(failed.google.change.kind,'no_data');assert.equal(failed.yandex.error,false);
  assert.equal(view.stats.google.currentTotal,6);assert.equal(view.stats.google.pairedTotal,5);
  assert.equal(view.stats.google.missingCount,1);assert.equal(view.stats.google.errorCount,1);assert.equal(view.stats.google.unmeasuredCount,0);
  assert.equal(view.stats.yandex.errorCount,0);assert.equal(view.stats.yandex.unmeasuredCount,1);
  const cohort=M.rankingsView(rankings,{cohort:'october-pages'});
  assert.equal(cohort.stats.google.currentTotal,3);assert.equal(cohort.stats.google.errorCount,0);assert.equal(cohort.stats.google.missingCount,0);
  const valid={project,reports:[report(rankings)]};assert.deepEqual(M.validateData(valid),[]);
  for(const mutate of [
    r=>r.after.rows.find(x=>x.id==='error').google=null,
    r=>r.after.rows.find(x=>x.id==='error').google=5,
    r=>r.after.rows.find(x=>x.id==='error').failedEngines=['google','google'],
    r=>r.after.rows.find(x=>x.id==='error').failedEngines=['bing'],
    r=>r.reference.rows[0].failedEngines=['google']
  ]){const d=structuredClone(rankings);mutate(d);assert.ok(M.validateData({project,reports:[report(d)]}).length);}
});

test('Frozen worked-pages cohort changes rows and all statistic denominators together',()=>{
  const rankings=rankingFixture(), view=M.rankingsView(rankings,{cohort:'october-pages'});
  assert.deepEqual(view.rows.map(r=>r.id),['a','b','new']);assert.equal(view.scope.id,'october-pages');
  assert.equal(view.stats.yandex.currentTotal,3);assert.equal(view.stats.yandex.total,2);
  assert.equal(view.stats.yandex.newCount,1);assert.equal(view.stats.yandex.currentTop10,2);
  assert.deepEqual(view.stats.yandex.top10,{before:1,after:1});
  assert.deepEqual(view.stats.yandex.movement,{up:1,down:0,same:0,outside:1});
  assert.throws(()=>M.rankingsView(rankings,{cohort:'selected-winners'}),/Неизвестная/);
  const renamed=rankingFixture();renamed.after.rows.find(r=>r.id==='b').query='Другая фраза';
  assert.equal(M.rankingsView(renamed).rows.find(r=>r.id==='b').isNew,true);
});

function trafficFixture(){
  const weeks=[
    {from:'2026-09-28',to:'2026-10-04',total:168,yandex:95,google:73,other:0},
    {from:'2026-10-05',to:'2026-10-11',total:189,yandex:101,google:88,other:0},
    {from:'2026-10-12',to:'2026-10-18',total:162,yandex:107,google:55,other:0},
    {from:'2026-10-19',to:'2026-10-25',total:224,yandex:109,google:115,other:0}
  ];
  return {visits:386,complete:false,sourceLabel:'Яндекс Метрика',note:'Данные по 25 октября.',attribution:'Последний значимый переход (Кросс-девайс)',coverage:{from:'2026-09-28',to:'2026-10-25'},
    periods:{before:{from:'2026-09-28',to:'2026-10-11',total:357,yandex:196,google:161,other:0},after:{from:'2026-10-12',to:'2026-10-25',total:386,yandex:216,google:170,other:0}},weeks,
    csv:'evidence/traffic/weekly-visits.csv'};
}

test('Validator reconciles full equal traffic periods, all search engines and weekly coverage',()=>{
  const input={project,reports:[report(rankingFixture(),trafficFixture())]};
  assert.deepEqual(M.validateData(input),[]);
  for(const mutate of [
    d=>d.reports[0].traffic.weeks[0].total++,
    d=>d.reports[0].traffic.periods.before.total++,
    d=>d.reports[0].traffic.periods.after.from='2026-10-13',
    d=>d.reports[0].traffic.coverage.to='2026-10-26',
    d=>d.reports[0].traffic.visits=387,
    d=>d.reports[0].rankings.cohorts[0].queryIds.push('unknown'),
    d=>d.reports[0].rankings.reference.engines.yandex.depth=0,
    d=>d.reports[0].rankings.after.rows[0].yandex=31
  ]){const d=structuredClone(input);mutate(d);assert.ok(M.validateData(d).length);}
});

test('Public projection preserves new report data but excludes private XMLStock material',async()=>{
  const {publicData,checkClientText}=await import('../scripts/build.mjs');
  const input={project,reports:[report(rankingFixture(),trafficFixture())]};
  input.reports[0].rankings.reference.raw='PRIVATE_TEST_VALUE';
  input.reports[0].rankings.after.engines.yandex.apiKey='PRIVATE_TEST_VALUE';
  input.reports[0].rankings.after.rows.find(r=>r.id==='error').failedEngines=['google'];
  input.reports[0].traffic.weeks[0].privateSource='PRIVATE_TEST_VALUE';
  input.reports[0].rankings.cohorts[0].selectionNotes='PRIVATE_TEST_VALUE';
  const d=publicData(input).reports[0];
  assert.equal(d.rankings.reference.date,'2026-10-19');assert.equal(d.rankings.after.engines.yandex.depth,30);
  assert.equal(d.rankings.cohorts[0].queryIds.length,3);assert.equal(d.traffic.weeks.length,4);
  assert.deepEqual(d.rankings.after.rows.find(r=>r.id==='error').failedEngines,['google']);
  assert.equal(d.traffic.periods.after.total,386);assert.ok(!JSON.stringify(d).includes('PRIVATE_TEST_VALUE'));
  for(const url of ['https://xmlstock.com/yandexlive/xml/?user=example&key=example','https://xmlstock.com/wordstat/json/?key=example'])assert.throws(()=>checkClientText(url));
});

test('Build copies the referenced traffic CSV without publishing private source files',async()=>{
  const {build}=await import('../scripts/build.mjs');
  fs.mkdirSync(path.join(root,'.qa'),{recursive:true});const output=fs.mkdtempSync(path.join(root,'.qa','xmlstock-build-'));
  const evidence = path.join(root,'evidence');
  fs.mkdirSync(evidence,{recursive:true});
  const fixture = fs.mkdtempSync(path.join(evidence,'qa-'));
  const csv = path.join(fixture,'weekly-visits.csv');
  try{
    fs.writeFileSync(csv,'week,visits\n2026-10-19,224\n');
    const traffic={...trafficFixture(),csv:`evidence/${path.basename(fixture)}/weekly-visits.csv`};
    await build({project,reports:[report(rankingFixture(),traffic)]},output);
    assert.deepEqual(fs.readFileSync(path.join(output,traffic.csv)),fs.readFileSync(csv));
    assert.ok(!fs.existsSync(path.join(output,'sources')));assert.ok(!fs.existsSync(path.join(output,'Доступы')));
  }finally{
    fs.rmSync(csv,{force:true});
    fs.rmdirSync(fixture);
    assert.ok(path.resolve(output).startsWith(path.join(root,'.qa','xmlstock-build-')));
    fs.rmSync(output,{recursive:true,force:true});
  }
});

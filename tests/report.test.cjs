const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../src/model.js');
const root = path.resolve(__dirname,'..');
const read = file => JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const project = read('data/project.json');
const reports = fs.readdirSync(path.join(root,'data/months')).filter(f => /^\d{4}-\d{2}\.json$/.test(f)).map(f => read('data/months/' + f));
fs.mkdirSync(path.join(root,'.qa'),{recursive:true});
test('Report belongs to Navistar and stored months validate', () => {
  assert.deepEqual(M.validateData({project,reports}),[]);
  assert.equal(project.id,'navistar');
  assert.equal(project.website,'https://navistar.su/');
  assert.ok(reports.some(report => report.month === '2026-12'));
  assert.equal(M.rankingsView(null),null);
});
test('Reserved measurement exposes saved history without current KPIs or invented movement',()=>{
  const snapshot=date=>({date,region:'Сургут',device:'Яндекс — смартфоны; Google — компьютеры',sourceKey:'topvisor:test',engines:{yandex:{device:2},google:{device:0}},rows:[{id:'a',query:'Тест',yandex:5,google:null}]});
  const start=snapshot('2026-03-09');delete start.rows[0].yandex;delete start.rows[0].google;
  const rankings={start,before:snapshot('2026-09-27'),after:null,pending:true,notes:['Исходного замера нет.']};
  const view=M.rankingsView(rankings);
  assert.equal(view.stats,null);assert.equal(view.pending,true);
  assert.equal(view.rows[0].yandex.before,5);assert.equal(view.rows[0].yandex.after,undefined);assert.equal(view.rows[0].yandex.start,undefined);
  assert.equal(view.rows[0].yandex.change.kind,'no_data');assert.equal(view.rows[0].google.before,null);
  const report={projectId:'navistar',month:'2026-10',status:'in_progress',intro:[],conclusions:[],rankings,traffic:null,works:[]};
  const fixtureProject={...project,currentMonth:report.month};
  assert.deepEqual(M.validateData({project:fixtureProject,reports:[report]}),[]);
  assert.ok(M.validateData({project:fixtureProject,reports:[{...report,status:'closed'}]}).length);
});
test('Future months and independent completed work IDs need no schedule', () => {
  const [year,month]=reports.map(r=>r.month).sort().at(-1).split('-').map(Number);
  const nextMonth=new Date(Date.UTC(year,month,1)).toISOString().slice(0,7);
  const next={projectId:'navistar',month:nextMonth,status:'in_progress',intro:[],conclusions:[],rankings:null,traffic:null,works:[{id:'example',title:'Работа',summary:'Описание',why:null,result:'Выполнено.'}]};
  const extended={project:{...project,currentMonth:nextMonth},reports:[...reports,next]};
  assert.deepEqual(M.validateData(extended),[]); assert.equal(M.defaultMonth(extended),nextMonth);
});
test('Public projection excludes private data and rejects another project and unsafe links', async () => {
  const {publicData,checkClientText}=await import('../scripts/build.mjs');
  const fixture=structuredClone({project,reports}); fixture.project.apiKey='PRIVATE_TEST_VALUE'; fixture.reports[0].internalSource={token:'PRIVATE_TEST_VALUE'};
  assert.ok(!JSON.stringify(publicData(fixture)).includes('PRIVATE_TEST_VALUE'));
  for(const value of ['Authorization: bearer sample','https://maestro-stom.ru/','C:\\private\\file.txt']) assert.throws(()=>checkClientText(value));
  for(const value of ['javascript:alert(1)','https://user:secret@example.com','evidence/../secret.txt']) assert.equal(M.safeHref(value),null);
});
test('Build publishes only referenced client evidence', async () => {
  const {build}=await import('../scripts/build.mjs'); const output=fs.mkdtempSync(path.join(root,'.qa','build-'));
  try {
    fs.mkdirSync(path.join(output,'evidence')); fs.writeFileSync(path.join(output,'evidence','obsolete.txt'),'old generated item');
    await build({project,reports},output);
    assert.ok(!fs.existsSync(path.join(output,'evidence','obsolete.txt'))); assert.ok(fs.existsSync(path.join(output,'report-data.js'))); assert.ok(!fs.existsSync(path.join(output,'sources')));
    for(const report of reports) for(const work of report.works) for(const e of work.evidence||[]) if(e.type==='link'&&e.url.startsWith('evidence/')) assert.deepEqual(fs.readFileSync(path.join(output,e.url)),fs.readFileSync(path.join(root,e.url)));
    for(const report of reports) for(const work of report.works) for(const file of work.retainedEvidence||[]) assert.deepEqual(fs.readFileSync(path.join(output,file)),fs.readFileSync(path.join(root,file)));
  } finally { assert.ok(path.resolve(output).startsWith(path.join(root,'.qa','build-'))); fs.rmSync(output,{recursive:true,force:true}); }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const M = require('../src/model.js');
const root = path.resolve(__dirname,'..');
const source = fs.readFileSync(path.join(root,'src/app.js'),'utf8');
const definitions = ['esc','strongHTML','detailParagraphsHTML'].map(name => source.match(new RegExp(`^  const ${name} = [^\\r\\n]+`, 'm'))[0]).join('\n');
const start = source.indexOf('  function tableHTML('), end = source.indexOf('  function renderDetail()',start);
const render = vm.runInNewContext(`(() => { ${definitions}\nconst linkHTML = item => '<a>' + esc(item.label) + '</a>';\n${source.slice(start,end)}\nreturn {tableHTML, sectionHTML, evidenceHTML}; })()`,{M});
const read = file => JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const data = {project:read('data/project.json'), reports:fs.readdirSync(path.join(root,'data/months')).filter(f => /^\d{4}-\d{2}\.json$/.test(f)).map(f => read('data/months/' + f))};
const table = {label:'Замеры', columns:['Показатель','Стало'], rows:[['Оценка','**85 баллов**'],['LCP',3.31]]};
function withSection(section) {
  const fixture = structuredClone(data);
  fixture.reports.at(-1).works.push({id:'inline-table-test',title:'Ускорили страницу',summary:'Изменили загрузку.',why:null,result:'Работа выполнена.',resultBullets:['Баннер загружается раньше.'],sections:[section],evidence:[]});
  return fixture;
}

test('A work with a list of published links can omit result prose', () => {
  const fixture = withSection({links:[{label:'Опубликованная страница',url:'https://navistar.su/'}]});
  const work = fixture.reports.at(-1).works.at(-1);
  work.result = '';
  delete work.resultBullets;
  assert.deepEqual(M.validateData(fixture),[]);
  assert.ok(render.sectionHTML(work.sections[0]).includes('<ul class="detail-links">'));
  work.sections = [];
  assert.ok(M.validateData(fixture).length);
});

test('Inline tables and following paragraphs keep their place without an empty heading', () => {
  const html = render.sectionHTML({title:'  ',text:'До таблицы.',bullets:['Список.'],table,afterText:'После **таблицы**.\n\nЕщё абзац.',links:[{label:'Источник'}]});
  assert.ok(!html.includes('<h3>') && !html.includes('<details') && !html.includes('<summary'));
  assert.ok(html.includes('<strong>85 баллов</strong>') && html.includes('<strong>таблицы</strong>'));
  const positions = ['До таблицы.','Список.','<table ','После <strong>таблицы</strong>.','Ещё абзац.','<a>Источник'].map(text => html.indexOf(text));
  assert.ok(positions.every(position => position >= 0));
  assert.deepEqual(positions,[...positions].sort((a,b) => a-b));
  assert.ok(html.includes('class="table-scroll" role="region" aria-label="Замеры" tabindex="0"'));
  assert.ok(render.sectionHTML({text:'Продолжение.'}).includes('<p>Продолжение.</p>'));
  assert.ok(!render.sectionHTML({text:'Продолжение.'}).includes('<h3>'));
});

test('Inline table headers, attributes, cells and text escape HTML before bold emphasis', () => {
  const html = render.sectionHTML({title:'<img src=x>',table:{label:'" onfocus="alert(1)',columns:['**<script>**','[Ссылка](javascript:alert(1))'],rows:[['**<img src=x onerror=alert(1)>**','<svg/onload=alert(1)>']]},afterText:'**<iframe src=x>**'});
  assert.ok(html.includes('<h3>&lt;img src=x&gt;</h3>'));
  assert.ok(html.includes('<strong>&lt;script&gt;</strong>'));
  assert.ok(html.includes('<strong>&lt;img src=x onerror=alert(1)&gt;</strong>'));
  assert.ok(html.includes('aria-label="&quot; onfocus=&quot;alert(1)"'));
  assert.ok(!/<(?:img|script|svg|iframe)\b/.test(html));
  assert.ok(!html.includes('href="javascript:') && html.includes('[Ссылка](javascript:alert(1))'));
});

test('Existing evidence tables keep plain text, expanded details and URL wrapping', () => {
  const html = render.evidenceHTML({type:'table',...table});
  assert.ok(html.startsWith('<details class="evidence-block" open>'));
  assert.ok(html.includes('**85 баллов**') && !html.includes('<strong>85 баллов</strong>'));
  const urls = render.evidenceHTML({type:'table',label:'Адреса',columns:['Услуга','Было','Стало'],rows:[['Тест','/old-page/','/new-page/']]});
  assert.ok(urls.includes('evidence-url-map') && urls.includes('/<wbr>old-<wbr>page/<wbr>'));
  assert.ok(!urls.includes('tabindex="0"'));
});

test('Section table validation rejects malformed rows and nontext trailing paragraphs', () => {
  assert.deepEqual(M.validateData(withSection({table,afterText:'Пояснение.'})),[]);
  assert.deepEqual(M.validateData(withSection({title:'',table:{columns:['Метка'],rows:[]}})),[]);
  for (const invalid of [null,[],{columns:[],rows:[]},{columns:[''],rows:[['x']]},{columns:['x'],rows:[['x','y']]},{columns:['x'],rows:[{}]},{columns:['x'],rows:[[{html:'x'}]]},{columns:['x'],rows:[[NaN]]},{columns:['x'],rows:[['x']],label:13}]) {
    assert.ok(M.validateData(withSection({table:invalid})).length,JSON.stringify(invalid));
  }
  assert.ok(M.validateData(withSection({afterText:{text:'Неверно'}})).length);
  assert.ok(M.validateData(withSection({title:42})).length);
});

test('Public projection preserves only supported inline table fields and result bullets', async () => {
  const {publicData} = await import('../scripts/build.mjs');
  const projected = publicData(withSection({table:{...table,privateNotes:'PRIVATE_SECTION_NOTE'},afterText:'После таблицы.',privateNotes:'PRIVATE_SECTION_NOTE'}));
  const work = projected.reports.at(-1).works.at(-1);
  assert.deepEqual(work.resultBullets,['Баннер загружается раньше.']);
  assert.deepEqual(work.sections[0].table,table);
  assert.equal(work.sections[0].afterText,'После таблицы.');
  assert.ok(!JSON.stringify(projected).includes('PRIVATE_SECTION_NOTE'));
});

test('A table note stays below the table, escapes HTML and survives the public projection', async () => {
  const {publicData} = await import('../scripts/build.mjs');
  const section = {table,note:'LCP — **пояснение** <script>unsafe</script>',afterText:'Вывод.'};
  const html = render.sectionHTML(section);
  assert.ok(html.indexOf('</table>') < html.indexOf('class="section-note"'));
  assert.ok(html.indexOf('class="section-note"') < html.indexOf('Вывод.'));
  assert.ok(html.includes('<strong>пояснение</strong> &lt;script&gt;unsafe&lt;/script&gt;'));
  assert.equal(publicData(withSection(section)).reports.at(-1).works.at(-1).sections[0].note,section.note);
  assert.ok(M.validateData(withSection({note:{html:'bad'}})).length);
});

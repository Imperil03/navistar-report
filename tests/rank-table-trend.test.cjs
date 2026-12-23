const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../src/model.js');

test('A single visible engine filters trends independently of the other engine',()=>{
  const change = kind => ({change:{kind}});
  const rows = [
    {query:'Билборды Сургут',direction:'Щиты',yandex:change('up'),google:change('down')},
    {query:'Реклама на щитах',direction:'Щиты',yandex:change('lost'),google:change('appeared')},
    {query:'Реклама в лифтах',direction:'Лифты',yandex:change('outside'),google:change('same')}
  ];
  assert.deepEqual(M.filterRows(rows,{engine:'yandex',trend:'down'}),[rows[1]]);
  assert.deepEqual(M.filterRows(rows,{engine:'google',trend:'down'}),[rows[0]]);
  assert.deepEqual(M.filterRows(rows,{engine:'google',trend:'same'}),[rows[2]]);
  assert.deepEqual(M.filterRows(rows,{engine:'yandex',trend:'up',search:'Сургут',direction:'Щиты'}),[rows[0]]);
  assert.deepEqual(M.filterRows(rows,{engine:'google',trend:'up',search:'Сургут'}),[]);
  assert.deepEqual(M.filterRows(rows,{trend:'down'}),[rows[0],rows[1]]);
});

test('The first comparison uses the original measurement and accounts for deeper checks',()=>{
  const snapshot = (date,depth,positions) => ({
    date,region:'Сургут',device:'Смартфоны',sourceKey:'topvisor:test',
    engines:Object.fromEntries(M.ENGINES.map(engine=>[engine,{
      provider:'topvisor',mode:'live',depth,rankBasis:'organic',region:'Сургут',device:2,language:'ru'
    }])),
    rows:positions.map((value,i)=>({id:String(i),query:'Запрос '+i,yandex:value,google:value}))
  });
  const start = snapshot('2026-12-06',10,[null,null,8]);
  const after = snapshot('2026-12-23',30,[15,3,2]);
  const view = M.rankingsView({start,after,pending:false});
  assert.equal(view.before,start);
  assert.deepEqual(view.stats.yandex.top10,{before:1,after:2});
  assert.equal(view.rows[0].yandex.after,15);
  assert.equal(view.rows[0].yandex.change.kind,'outside');
  assert.equal(view.rows[1].yandex.change.kind,'appeared');
  assert.deepEqual(view.rows[2].yandex.change,{kind:'up',amount:6});
});

test('Table movement uses signed arithmetic between actual positions independently of rank buckets',()=>{
  assert.deepEqual(M.rankDisplayChange(22,17),{kind:'up',amount:5});
  assert.deepEqual(M.rankDisplayChange(16,17),{kind:'down',amount:1});
  assert.deepEqual(M.rankDisplayChange(32,11),{kind:'up',amount:21});
  assert.deepEqual(M.rankDisplayChange(17,22),{kind:'down',amount:5});
  assert.deepEqual(M.rankDisplayChange(4,4),{kind:'same',amount:0});
});

test('Unknown display-101 values never manufacture a numeric movement',()=>{
  assert.equal(M.displayRank(null),101);assert.equal(M.displayRank(undefined),101);
  assert.deepEqual(M.rankDisplayChange(null,6),{kind:'appeared',amount:null});
  assert.deepEqual(M.rankDisplayChange(undefined,6),{kind:'new',amount:null});
  assert.deepEqual(M.rankDisplayChange(6,null),{kind:'lost',amount:null});
  for(const pair of [[6,undefined],[null,null],[undefined,undefined],[undefined,null],[null,undefined],['101',6],[6,'—'],[0,6],[6,0],[NaN,6]]){
    assert.deepEqual(M.rankDisplayChange(...pair),{kind:'no_data',amount:null});
  }
  assert.deepEqual(M.rankDisplayChange(101,9),{kind:'up',amount:92});
});

test('Date visibility counts all filtered requests rather than the displayed page',()=>{
  const rows=Array.from({length:30},(_,i)=>({id:String(i),query:'Запрос '+i,direction:'Наружная реклама',yandex:{start:undefined,before:i<15?8:22,after:i<25?6:17},google:{start:undefined,before:16,after:i<10?9:null}}));
  const original=structuredClone(rows);
  assert.deepEqual(M.rankVisibility(rows,'yandex','before'),{total:30,top10:15,percent:50,measured:30});
  assert.deepEqual(M.rankVisibility(rows,'yandex','after'),{total:30,top10:25,percent:25/30*100,measured:30});
  assert.equal(M.rankVisibility(rows.slice(0,25),'yandex','after').percent,100);
  assert.deepEqual(M.rankVisibility(rows,'google','after'),{total:30,top10:10,percent:10/30*100,measured:30});
  assert.deepEqual(M.rankVisibility(rows,'yandex','start'),{total:30,top10:0,percent:0,measured:0});
  assert.deepEqual(rows,original);
});

test('Group and search visibility follow the same complete filtered rows',()=>{
  const rows=[
    {id:'a',query:'Наружная реклама Сургут',direction:'Наружная реклама',yandex:{before:null,after:6}},
    {id:'b',query:'Наружная реклама стоимость',direction:'Наружная реклама',yandex:{before:10,after:5}},
    {id:'c',query:'Наружная реклама под ключ',direction:'Наружная реклама',yandex:{before:8,after:null}},
    {id:'d',query:'Билборды Сургут',direction:'Билборды',yandex:{before:22,after:17}},
    {id:'e',query:'Билборды цена',direction:'Билборды',yandex:{before:undefined,after:9}}
  ];
  const group=M.filterRows(rows,{direction:'Наружная реклама'});
  assert.deepEqual(M.rankVisibility(group,'yandex','after'),{total:3,top10:2,percent:2/3*100,measured:3});
  const search=M.filterRows(rows,{search:'билборды'});
  assert.deepEqual(M.rankVisibility(search,'yandex','before'),{total:2,top10:0,percent:0,measured:1});
  assert.deepEqual(M.rankVisibility(search,'yandex','after'),{total:2,top10:1,percent:50,measured:2});
  assert.deepEqual(M.rankVisibility(M.filterRows(rows,{search:'нет такого запроса'}),'yandex','after'),{total:0,top10:0,percent:null,measured:0});
});

test('Display movement does not disable incompatible measurement guards or alter stored positions',()=>{
  const snapshot=(date,device,rank)=>({date,region:'Сургут',device:device===2?'Смартфоны':'Компьютеры',sourceKey:'topvisor:test',sourceLabel:'Топвизор',engines:Object.fromEntries(M.ENGINES.map(engine=>[engine,{provider:'topvisor',mode:'live',depth:30,rankBasis:'organic',region:'Сургут',device,language:'ru'}])),rows:[{id:'a',query:'Билборды',direction:'Билборды',yandex:rank,google:rank}]});
  const source={start:snapshot('2026-03-09',0,undefined),before:snapshot('2026-09-27',0,22),after:snapshot('2026-10-28',2,17),pending:false,presentation:{comparison:'previous_month',missingRank:101}};
  const original=structuredClone(source),view=M.rankingsView(source),row=view.rows[0];
  assert.equal(view.comparisons.yandex.comparable,false);
  assert.equal(row.yandex.change.kind,'no_data');
  assert.deepEqual(M.rankDisplayChange(row.yandex.before,row.yandex.after),{kind:'up',amount:5});
  assert.equal(row.yandex.start,undefined);
  assert.deepEqual(source,original);
});

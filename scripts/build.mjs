import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {root, readJSON} from './storage.mjs';
const require = createRequire(import.meta.url);
const M = require('../src/model.js');
const pick = (value, keys) => Object.fromEntries(keys.filter(k => value?.[k] !== undefined).map(k => [k,value[k]]));
const link = item => pick(item,['label','url']);

export function publicData(input) {
  const snapshot = value => value ? {
    ...pick(value,['date','region','device','sourceKey','sourceLabel']),
    engines:Object.fromEntries(M.ENGINES.map(e => [e,pick(value.engines?.[e],['searcher','index','region','device','language','provider','mode','depth','rankBasis'])])),
    rows:value.rows.map(r => pick(r,['id','query','direction','yandex','google','failedEngines'])),
  } : null;
  return {
    project:pick(input.project,['id','name','subtitle','website','currentMonth','timezone']),
    reports:input.reports.map(report => ({
      ...pick(report,['projectId','month','status','intro','conclusions','worksIntro']),
      traffic:report.traffic ? {...pick(report.traffic,['visits','complete','sourceLabel','note','attribution','csv']),
        ...(report.traffic.coverage ? {coverage:pick(report.traffic.coverage,['from','to'])} : {}),
        ...(report.traffic.periods ? {periods:Object.fromEntries(['baseline','before','after'].filter(key=>report.traffic.periods[key]).map(key => [key,pick(report.traffic.periods[key],['from','to','total','yandex','google','other'])]))} : {}),
        ...(report.traffic.weeks ? {weeks:report.traffic.weeks.map(w => pick(w,['from','to','total','yandex','google','other']))} : {}),
        ...(report.traffic.forecast ? {forecast:{...pick(report.traffic.forecast,['from','to','observedThrough','observed','method']),
          days:report.traffic.forecast.days.map(d => pick(d,['date','visits']))}} : {})} : null,
      archive:report.archive ? {
        sourceLabel:report.archive.sourceLabel,
        dates:Object.fromEntries(M.ENGINES.map(e => [e,report.archive.dates[e].map(d => pick(d,['label','date']))])),
        kpis:Object.fromEntries(M.ENGINES.map(e => [e,Object.fromEntries(['top10','top3'].map(top => [top,pick(report.archive.kpis[e][top],['title','before','after','change'])]))])),
        rows:report.archive.rows.map(r => pick(r,['id','query','direction','yandex','google'])),
      } : null,
      rankings:report.rankings ? {...pick(report.rankings,report.rankings.presentation?.comparison === 'previous_month' ? ['pending'] : ['pending','notes']),start:snapshot(report.rankings.start),before:snapshot(report.rankings.before),after:snapshot(report.rankings.after),
        ...(report.rankings.presentation ? {presentation:pick(report.rankings.presentation,['comparison','missingRank','kpiSummary'])} : {}),
        ...(report.rankings.reference && report.rankings.presentation?.comparison !== 'previous_month' ? {reference:snapshot(report.rankings.reference)} : {}),
        ...(report.rankings.kpiBaseline ? {kpiBaseline:snapshot(report.rankings.kpiBaseline)} : {}),
        ...(report.rankings.cohorts ? {cohorts:report.rankings.cohorts.map(c => ({...pick(c,['id','label']),queryIds:[...c.queryIds]}))} : {})} : null,
      works:report.works.map(work => ({...pick(work,['id','aliases','title','summary','why','result','resultTitle','resultBullets']),
        sections:(work.sections || []).map(s => ({...pick(s,['title','text','ordered','note','afterText','afterLinks']),
          ...(s.bullets ? {bullets:s.bullets.map(item => typeof item === 'string' ? item : link(item))} : {}),
          ...(s.table ? {table:pick(s.table,['columns','rows','label'])} : {}),links:(s.links || []).map(link)})),
        evidence:(work.evidence || []).map(e => ({...pick(e,['type','label','url','text','before','after','columns','rows']),
          ...(e.type === 'comparison' ? pick(e,['beforeImage','afterImage','beforeAlt','afterAlt','fullPage']) : {})})),
      })),
    })),
  };
}
export async function loadData(directory = root) {
  const names = (await fs.readdir(path.join(directory,'data/months'))).filter(n => /^\d{4}-\d{2}\.json$/.test(n)).sort();
  const reports = await Promise.all(names.map(n => readJSON(path.join(directory,'data/months',n))));
  reports.forEach((r,i) => { if (r.month !== names[i].slice(0,7)) throw new Error('Месяц не совпадает с именем файла.'); });
  return {project:await readJSON(path.join(directory,'data/project.json')),reports};
}
export function checkClientText(text) {
  const forbidden = /maestro-stom\.ru|Маэстро|api\.topvisor\.com|TOPVISOR_API_KEY|api-ключ|Authorization\s*[:=]|bearer\s+[a-z0-9]|xmlstock\.com\/(?:yandexlive|yandex|google|wordstat)\/(?:xml|json)\/|(?:^|[\s"'(])[a-z]:[\\/]|\b[a-f0-9]{32}\b/i;
  if (forbidden.test(text)) throw new Error('В клиентских файлах найдены чужие данные или служебные значения.');
}
export async function build(input, output = path.join(root,'public')) {
  const errors = M.validateData(input);
  if (errors.length) throw new Error(errors.join('\n'));
  const data = publicData(input), files = new Map();
  for (const file of ['styles.css','results.css','adapt.css','model.js','app.js']) files.set(file,await fs.readFile(path.join(root,'src',file)));
  const serialized = JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
  files.set('report-data.js',Buffer.from(`window.REPORT_DATA = ${serialized};\n`));
  let html = await fs.readFile(path.join(root,'src/index.html'),'utf8');
  html = html.replace(/(src|href)="(report-data\.js|model\.js|app\.js|styles\.css|results\.css|adapt\.css)"/g, (_,attr,file) => `${attr}="${file}?v=${createHash('sha256').update(files.get(file)).digest('hex').slice(0,12)}"`);
  files.set('index.html',Buffer.from(html)); files.set('.nojekyll',Buffer.from(''));
  for (const name of await fs.readdir(path.join(root,'assets/fonts'))) if (/\.woff2$/.test(name)) files.set('assets/fonts/' + name,await fs.readFile(path.join(root,'assets/fonts',name)));
  files.set('assets/fonts/OFL.txt',await fs.readFile(path.join(root,'assets/fonts/OFL.txt')));
  const links = input.reports.flatMap(report => [
    ...(report.traffic?.csv ? [{url:report.traffic.csv}] : []),
    ...report.works.flatMap(work => [
      ...(work.evidence || []).flatMap(item => item.type === 'link' ? [item] : item.type === 'comparison' ? ['beforeImage','afterImage'].filter(key => item[key]).map(key => ({url:item[key]})) : []),
      ...(work.sections || []).flatMap(s => s.links || []),
      ...(work.sections || []).flatMap(s => (s.bullets || []).filter(item => typeof item !== 'string')),
      ...(work.retainedEvidence || []).map(url => ({url}))
    ])
  ]);
  const evidencePaths = new Set(links.map(item => item.url).filter(url => url?.startsWith('evidence/')));
  if (evidencePaths.size) {
    const evidenceRoot = (await fs.realpath(path.join(root,'evidence')) + path.sep).toLowerCase();
    for (const relative of evidencePaths) {
      const source = await fs.realpath(path.resolve(root,relative));
      if (!source.toLowerCase().startsWith(evidenceRoot) || !/\.(pdf|csv|xlsx|zip|xml|txt|png|jpe?g|webp)$/i.test(source)) throw new Error('Подтверждение должно быть разрешённым файлом внутри evidence.');
      files.set(relative,await fs.readFile(source));
    }
  }
  for (const [name,body] of files) if (/\.(html|css|js|json|txt|csv|xml)$/.test(name)) checkClientText(body.toString('utf8'));
  await fs.mkdir(output,{recursive:true});
  for (const [relative,body] of files) {
    const target = path.resolve(output,relative);
    if (!target.startsWith(path.resolve(output) + path.sep)) throw new Error('Неверный путь клиентского файла.');
    await fs.mkdir(path.dirname(target),{recursive:true}); await fs.writeFile(target,body);
  }
  // Keep explicitly retained published evidence even after shortening a work's text.
  const evidenceOutput = path.resolve(output,'evidence');
  const generated = await fs.readdir(evidenceOutput,{recursive:true}).catch(error => {
    if (error.code === 'ENOENT') return []; throw error;
  });
  for (const relative of generated) {
    const target = path.resolve(evidenceOutput,relative);
    if (!target.startsWith(evidenceOutput + path.sep)) throw new Error('Неверный путь готового подтверждения.');
    if ((await fs.lstat(target)).isFile() && !files.has('evidence/' + relative.split(path.sep).join('/'))) await fs.unlink(target);
  }
  return {months:data.reports.length,works:data.reports.reduce((n,r) => n + r.works.length,0),files:files.size,output};
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await build(await loadData()),null,2)); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}

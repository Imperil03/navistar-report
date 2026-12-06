import path from 'node:path';
import {root, readJSON, atomicJSON, saveMonth} from './storage.mjs';

try {
  const [action, month] = process.argv.slice(2);
  if (!['create','close'].includes(action) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Использование: npm run month -- create|close YYYY-MM');
  const project = await readJSON(path.join(root,'data/project.json'));
  const target = path.join(root,'data/months',month + '.json');
  let report; try { report = await readJSON(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (action === 'create') {
    if (report) throw new Error('Месяц уже существует. Его данные не изменены.');
    report = {projectId:project.id,month,status:'in_progress',intro:[],conclusions:[],traffic:null,rankings:null,works:[]};
    await saveMonth(report); await atomicJSON(path.join(root,'data/project.json'),{...project,currentMonth:month});
  } else {
    if (!report) throw new Error('Месяц не найден.');
    if (report.archive) throw new Error('Исторический архив не изменяется.');
    if (report.rankings?.pending) throw new Error('Новый замер пока ожидается. Добавьте согласованную дату перед закрытием месяца.');
    if (!report.rankings && !report.works.length && !report.intro.length) throw new Error('В отчёте пока нет данных для подведения итогов.');
    await saveMonth({...report,status:'closed'});
  }
  console.log(JSON.stringify({action,month,saved:true}));
} catch (e) { console.error(e.message); process.exitCode = 1; }

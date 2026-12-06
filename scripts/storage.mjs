import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const readJSON = async file => JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
export async function atomicJSON(file, value) {
  await fs.mkdir(path.dirname(file), {recursive:true});
  const temporary = file + `.tmp-${process.pid}`;
  try { await fs.writeFile(temporary, JSON.stringify(value, null, 2) + '\n', {flag:'wx'}); await fs.rename(temporary, file); }
  finally { await fs.rm(temporary, {force:true}); }
}
export async function saveMonth(report, {directory = root} = {}) {
  const file = path.join(directory, 'data/months', report.month + '.json');
  let previous;
  try { previous = await readJSON(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (previous && JSON.stringify(previous) === JSON.stringify(report)) return false;
  if (previous) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await atomicJSON(path.join(directory, 'sources/backups', `${report.month}-${stamp}-${process.pid}.json`), previous);
  }
  await atomicJSON(file, report);
  return true;
}

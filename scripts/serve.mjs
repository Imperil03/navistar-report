import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const port = Number(process.env.PORT || 4173);
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.pdf':'application/pdf','.txt':'text/plain; charset=utf-8','.csv':'text/csv; charset=utf-8','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
http.createServer(async (request,response) => {
  try {
    const url = new URL(request.url,'http://localhost');
    let relative = decodeURIComponent(url.pathname.slice(1));
    if (!relative || relative.endsWith('/')) relative += 'index.html';
    const file = path.resolve(base,relative);
    if (!file.startsWith(base + path.sep)) throw new Error('Invalid path');
    const content = await fs.readFile(file);
    response.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    response.end(content);
  } catch (_) {response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}); response.end('Файл не найден');}
}).listen(port,'127.0.0.1',() => console.log(`SEO-отчёт: http://127.0.0.1:${port}/`));

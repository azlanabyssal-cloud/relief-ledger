import http from 'node:http';
import { handle } from './app.js';

const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b ? JSON.parse(b) : {})); });

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const out = await handle(req.method, u.pathname, req.method === 'POST' ? await readBody(req) : {});
  res.writeHead(out.code, { 'content-type': out.type });
  res.end(out.body);
}).listen(Number(process.env.PORT) || 3000, () => console.log(`Relief Ledger on http://localhost:${process.env.PORT || 3000}`));

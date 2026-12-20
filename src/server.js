import http from 'node:http';
import { handle } from './app.js';

// Reads at most 100 KB. Bad JSON or an oversized body becomes a normal 400, never a crashed server.
const LIMIT = 100_000;
const readBody = (req) => new Promise((resolve) => {
  let b = '', over = false;
  req.on('data', (c) => { if (b.length + c.length > LIMIT) { over = true; return; } b += c; });
  req.on('end', () => { if (over) return resolve({ __error: 'body too large' }); try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({ __error: 'invalid JSON' }); } });
  req.on('error', () => resolve({ __error: 'request error' }));
});

http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];   // never throws, whatever was typed
  const body = req.method === 'POST' ? await readBody(req) : {};
  const out = body?.__error ? { code: 400, type: 'application/json', body: JSON.stringify({ ok: false, error: body.__error }) } : await handle(req.method, path, body, req.headers.authorization, req.headers['x-request-id'], req.headers['x-sandbox']);
  res.writeHead(out.code, { 'content-type': out.type, ...out.headers });
  res.end(out.body);
}).listen(Number(process.env.PORT) || 3000, () => console.log(`Relief Ledger on http://localhost:${process.env.PORT || 3000}`));

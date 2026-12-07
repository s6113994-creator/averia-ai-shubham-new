import http from 'node:http';
import { verifyGenesisProjectFiles } from './genesisVerify.js';
import dailyNewsSyncHandler from '../api/cron/daily-news-sync.js';
import searchSyncHandler from '../api/news/search-sync.js';
import verifyUploadHandler from '../api/news/verify-upload.js';

const PORT = Number(process.env.PORT || 3001);

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(body));
}

export const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/api/health') {
    sendJson(res, 200, { ok: true, service: 'averia-genesis-verifier' });
    return;
  }

  if (urlPath === '/api/cron/daily-news-sync' && (req.method === 'GET' || req.method === 'POST')) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const query = Object.fromEntries(urlObj.searchParams.entries());
    const adaptedReq = {
      method: req.method,
      headers: req.headers,
      query,
      body: raw || '{}',
    };
    const adaptedRes = {
      statusCode: 200,
      setHeader(k: string, v: string) { res.setHeader(k, v); },
      status(code: number) { this.statusCode = code; return this; },
      json(data: unknown) {
        res.writeHead(this.statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      },
      end(body?: string) {
        res.writeHead(this.statusCode);
        res.end(body);
      },
    };
    await dailyNewsSyncHandler(adaptedReq, adaptedRes);
    return;
  }

  if (urlPath === '/api/news/search-sync' && (req.method === 'GET' || req.method === 'POST')) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const query = Object.fromEntries(urlObj.searchParams.entries());
    const adaptedReq = {
      method: req.method,
      headers: req.headers,
      query,
      body: raw || '{}',
    };
    const adaptedRes = {
      statusCode: 200,
      setHeader(k: string, v: string) { res.setHeader(k, v); },
      status(code: number) { this.statusCode = code; return this; },
      json(data: unknown) {
        res.writeHead(this.statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      },
      end(body?: string) {
        res.writeHead(this.statusCode);
        res.end(body);
      },
    };
    await searchSyncHandler(adaptedReq, adaptedRes);
    return;
  }

  if (urlPath === '/api/news/verify-upload' && req.method === 'POST') {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    const urlObj = new URL(req.url || '/', 'http://localhost');
    const query = Object.fromEntries(urlObj.searchParams.entries());
    const adaptedReq = {
      method: req.method,
      headers: req.headers,
      query,
      body: raw || '{}',
    };
    const adaptedRes = {
      statusCode: 200,
      setHeader(k: string, v: string) { res.setHeader(k, v); },
      status(code: number) { this.statusCode = code; return this; },
      json(data: unknown) {
        res.writeHead(this.statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      },
      end(body?: string) {
        res.writeHead(this.statusCode);
        res.end(body);
      },
    };
    await verifyUploadHandler(adaptedReq, adaptedRes);
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/genesis/verify') {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      const payload = raw ? JSON.parse(raw) : {};
      const files = Array.isArray(payload.files) ? payload.files : [];
      const result = await verifyGenesisProjectFiles(files, payload.manifest);
      sendJson(res, 200, result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Verification error';
      sendJson(res, 400, { ok: false, errors: [{ file: 'unknown', line: 1, message, rule: 'request-error' }] });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

if (process.argv[1] && process.argv[1].endsWith('index.ts')) {
  server.listen(PORT, () => {
    console.log(`[Averia Genesis Server] Listening on http://localhost:${PORT}`);
  });
}

export default server;

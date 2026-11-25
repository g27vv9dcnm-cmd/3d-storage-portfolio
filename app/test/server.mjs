// Dev/test server: serves the repo like the published Artifact page.
//   GET /            index.html wrapped in the publish skeleton (SPEC §1)
//   /_blob/<id>      in-memory asset store: PUT (raw body + content-type), GET/HEAD, DELETE → {deleted}
//   everything else  static files from the repo root (dotfiles and node_modules are not served)
// CLI: node test/server.mjs [--port 5173]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// What claude.ai wraps around index.html at publish time.
export const SKELETON_HEAD = '<!doctype html><html><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
  + '<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}'
  + 'body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style></head><body>';
export const SKELETON_TAIL = '</body></html>';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function send(res, status, body = '', headers = {}) {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handleBlob(req, res, id, blobs) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return send(res, 400, 'bad asset id');
  if (req.method === 'PUT' || req.method === 'POST') {
    const body = await readBody(req);
    if (!body.length) return send(res, 400, 'empty body');
    blobs.set(id, { type: req.headers['content-type'] || 'application/octet-stream', body });
    return send(res, 201, JSON.stringify({ id, url: `/_blob/${id}`, sizeBytes: body.length }), { 'content-type': 'application/json' });
  }
  if (req.method === 'DELETE') {
    const deleted = blobs.delete(id);
    return send(res, 200, JSON.stringify({ deleted }), { 'content-type': 'application/json' });
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    const blob = blobs.get(id);
    if (!blob) return send(res, 404, 'not found');
    res.writeHead(200, { 'content-type': blob.type, 'content-length': blob.body.length, 'cache-control': 'no-store' });
    return res.end(req.method === 'HEAD' ? undefined : blob.body);
  }
  return send(res, 405, 'method not allowed', { allow: 'GET, HEAD, PUT, DELETE' });
}

async function handleStatic(req, res, pathname, root) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
  if (pathname === '/favicon.ico') return send(res, 204);
  if (pathname === '/' || pathname === '/index.html') {
    const page = await readFile(path.join(root, 'index.html'), 'utf8');
    return send(res, 200, req.method === 'HEAD' ? undefined : SKELETON_HEAD + page + SKELETON_TAIL, { 'content-type': TYPES['.html'] });
  }
  const rel = path.normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
  const file = path.join(root, rel);
  const parts = rel.split(/[/\\]/);
  if (!file.startsWith(root + path.sep) || parts.some((p) => p.startsWith('.') || p === 'node_modules')) {
    return send(res, 404, 'not found');
  }
  let info;
  try {
    info = await stat(file);
  } catch {
    return send(res, 404, 'not found');
  }
  if (!info.isFile()) return send(res, 404, 'not found');
  const body = await readFile(file);
  return send(res, 200, req.method === 'HEAD' ? undefined : body, {
    'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
  });
}

export function startServer({ port = 0, host = '127.0.0.1', root = ROOT, quiet = true } = {}) {
  const blobs = new Map();
  const server = http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (!quiet) console.log(req.method, pathname);
      const blob = /^\/_blob\/([^/]+)$/.exec(pathname);
      if (blob) await handleBlob(req, res, blob[1], blobs);
      else await handleStatic(req, res, pathname, root);
    } catch (err) {
      console.error('[server]', err);
      if (!res.headersSent) send(res, 500, 'internal error');
      else res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const url = `http://${host}:${addr.port}`;
      resolve({
        url,
        port: addr.port,
        blobs,
        close: () => new Promise((done) => {
          server.closeAllConnections?.();
          server.close(() => done());
        }),
      });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const i = process.argv.indexOf('--port');
  const port = i > 0 ? Number(process.argv[i + 1]) : 5173;
  const { url } = await startServer({ port, quiet: !process.argv.includes('--verbose') });
  console.log(`しまいどころ dev server: ${url}  (Ctrl+C to stop)`);
}

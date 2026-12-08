import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { Store } from './database.js';
import { TestExecutor } from './executor.js';
import { TestingMcp } from './mcp.js';
import { generateCase } from './generator.js';
import { checkChromium } from './browser-check.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

export async function startHttp(port = Number(process.env.PORT || 3000)) {
  const store = new Store(undefined, `http://127.0.0.1:${port}`);
  const executor = new TestExecutor(store);
  const mcp = new TestingMcp(store, executor);
  await mcp.start();
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url, mcp);
        return;
      }
      if (url.pathname.startsWith('/artifacts/')) {
        await serveFile(res, resolve(process.env.ARTIFACTS_DIR || './data/artifacts'), url.pathname.slice('/artifacts/'.length));
        return;
      }
      if (url.pathname === '/demo' || url.pathname.startsWith('/demo/')) {
        const root = resolve(process.cwd(), 'demo-site');
        await serveFile(res, root, url.pathname.slice('/demo/'.length) || 'index.html');
        return;
      }
      const dist = resolve(process.cwd(), 'dist');
      try {
        await serveFile(res, dist, url.pathname.slice(1) || 'index.html');
      } catch {
        if (req.method === 'GET') await serveFile(res, dist, 'index.html');
        else throw new Error('资源不存在');
      }
    } catch (error) {
      json(res, 500, { error: error instanceof Error ? error.message : '服务器内部错误' });
    }
  });
  server.on('clientError', (_error, socket) => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'));
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolveListen);
  });
  console.log(`\nWeb UI测试助手已启动：http://127.0.0.1:${port}`);
  console.log(`演示被测网站：http://127.0.0.1:${port}/demo/`);
  console.log(`MCP：官方SDK InMemory客户端/服务端，9个工具已注册`);
  const browser = checkChromium();
  if (!browser.available) {
    console.warn('\n[警告] 未检测到 Chromium，测试执行会失败。');
    console.warn(`请先执行：${browser.hint}`);
    if (browser.executablePath) console.warn(`期望路径：${browser.executablePath}`);
  }
  const shutdown = async () => {
    await mcp.close();
    store.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return { server, store, mcp };
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL, mcp: TestingMcp) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/health') {
    const browser = checkChromium();
    return json(res, 200, {
      status: 'ok',
      llmConfigured: Boolean(process.env.LLM_API_KEY),
      browserAvailable: browser.available,
      browserHint: browser.available ? undefined : browser.hint,
    });
  }
  if (route === 'GET /api/projects') return json(res, 200, await mcp.call('list_projects'));
  if (route === 'GET /api/tools') return json(res, 200, { tools: await mcp.listTools() });
  if (route === 'GET /api/cases') return json(res, 200, await mcp.call('get_case'));
  if (route === 'POST /api/generate') {
    const body = await bodyJson(req);
    if (typeof body.requirement !== 'string' || body.requirement.trim().length < 5 || body.requirement.length > 4000) {
      return json(res, 400, { error: '测试需求长度应为5—4000个字符' });
    }
    return json(res, 200, await generateCase(body.requirement.trim()));
  }
  if (route === 'POST /api/cases/validate') return json(res, 200, await mcp.call('validate_case', await bodyJson(req)));
  if (route === 'POST /api/cases') return json(res, 200, await mcp.call('save_case', await bodyJson(req)));
  const caseMatch = url.pathname.match(/^\/api\/cases\/([0-9a-f-]+)$/i);
  if (caseMatch && req.method === 'GET') return json(res, 200, await mcp.call('get_case', { caseId: caseMatch[1] }));
  if (caseMatch && req.method === 'PUT') return json(res, 200, await mcp.call('save_case', { ...await bodyJson(req), caseId: caseMatch[1] }));
  if (route === 'POST /api/runs/authorize') return json(res, 200, await mcp.call('authorize_test_run', await bodyJson(req)));
  if (route === 'POST /api/runs') return json(res, 200, await mcp.call('start_test_run', await bodyJson(req)));
  if (route === 'GET /api/runs') return json(res, 200, await mcp.call('get_run_status'));
  const runMatch = url.pathname.match(/^\/api\/runs\/([0-9a-f-]+)(\/report|\/cancel)?$/i);
  if (runMatch && req.method === 'GET') return json(res, 200, await mcp.call(runMatch[2] === '/report' ? 'get_run_report' : 'get_run_status', { runId: runMatch[1] }));
  if (runMatch && runMatch[2] === '/cancel' && req.method === 'POST') return json(res, 200, await mcp.call('cancel_test_run', { runId: runMatch[1] }));
  json(res, 404, { error: 'API不存在' });
}

async function bodyJson(req: IncomingMessage): Promise<any> {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 100000) throw new Error('请求内容过大');
  }
  try { return text ? JSON.parse(text) : {}; }
  catch { throw new Error('请求必须为JSON格式'); }
}

function json(res: ServerResponse, status: number, data: unknown) {
  if (res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function serveFile(res: ServerResponse, root: string, relative: string) {
  let decoded: string;
  try { decoded = decodeURIComponent(relative); }
  catch { throw new Error('资源路径无效'); }
  const path = resolve(root, decoded);
  if (path !== root && !path.startsWith(root.endsWith(sep) ? root : root + sep)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  const info = await stat(path);
  if (!info.isFile()) throw new Error('资源不存在');
  const content = await readFile(path);
  res.writeHead(200, { 'Content-Type': MIME[extname(path)] || 'application/octet-stream', 'Content-Length': content.length });
  res.end(content);
}

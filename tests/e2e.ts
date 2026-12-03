import assert from 'node:assert/strict';


process.env.PORT = '3100';
process.env.DATABASE_PATH = ':memory:';
process.env.ARTIFACTS_DIR = './data/e2e-artifacts';
delete process.env.LLM_API_KEY;

const { startHttp } = await import('../server/http.js');
const { offlineTemplate } = await import('../server/generator.js');
const { canonicalYaml } = await import('../shared/case-schema.js');
const { server, store, mcp } = await startHttp(3100);
try {
  const base = 'http://127.0.0.1:3100';
  const generated = await fetch(`${base}/api/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requirement: '测试酒店搜索功能，城市为上海，验证结果列表至少包含一家酒店。' }),
  }).then(res => res.json());
  assert.equal(generated.mode, 'offline-template');
  assert.equal(generated.yaml.includes('steps:'), true);

  const saved = await fetch(`${base}/api/cases`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ yaml: generated.yaml, mode: generated.mode }),
  }).then(res => res.json());
  assert.ok(saved.case.id);

  const authorization = await fetch(`${base}/api/runs/authorize`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ caseId: saved.case.id, caseHash: saved.case.hash }),
  }).then(res => res.json());
  const started = await fetch(`${base}/api/runs`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ caseId: saved.case.id, caseHash: saved.case.hash, authorization: authorization.authorization }),
  }).then(res => res.json());
  let run: any;
  for (let i = 0; i < 40; i++) {
    await new Promise(resolve => setTimeout(resolve, 300));
    run = await fetch(`${base}/api/runs/${started.run.id}/report`).then(res => res.json());
    if (!['queued', 'running'].includes(run.report.status)) break;
  }
  assert.equal(run.report.status, 'passed', JSON.stringify(run.report));
  assert.equal(run.report.steps.length, 7);
  assert.ok(run.report.steps.every((step: any) => step.screenshot && step.status === 'passed'));
  assert.equal(run.report.firstFailedStep, null);

  const badCase = offlineTemplate('测试酒店搜索功能，城市为上海，验证结果列表至少包含一家酒店。') as any;
  badCase.steps.at(-1).expected = 'min:99';
  const failedSaved = store.saveCase(canonicalYaml(badCase), 'test');
  const failedAuth = store.authorize(failedSaved.id, failedSaved.hash);
  const failedRun = store.startRun(failedSaved.id, failedSaved.hash, failedAuth);
  const { TestExecutor } = await import('../server/executor.js');
  const failedResult = await new TestExecutor(store).execute(failedRun.id);
  assert.equal(failedResult.status, 'failed');
  assert.equal(failedResult.steps.at(-1).status, 'failed');
  assert.ok(failedResult.steps.at(-1).error.includes('期望至少99个'));

  const externalCase = offlineTemplate('测试酒店搜索功能，城市为上海，验证结果列表至少包含一家酒店。') as any;
  externalCase.steps[0].url = 'https://example.com';
  const externalSaved = store.saveCase(canonicalYaml(externalCase), 'test');
  const externalAuth = store.authorize(externalSaved.id, externalSaved.hash);
  const externalRun = store.startRun(externalSaved.id, externalSaved.hash, externalAuth);
  const externalResult = await new TestExecutor(store).execute(externalRun.id);
  assert.equal(externalResult.status, 'error');
  assert.ok(externalResult.steps[0].error.includes('白名单外地址'));
  console.log('E2E PASS：生成→MCP保存→确认→浏览器执行→截图报告；失败断言已正确定位。');
} finally {
  await mcp.close(); store.close();
  await new Promise<void>(resolve => server.close(() => resolve()));
}

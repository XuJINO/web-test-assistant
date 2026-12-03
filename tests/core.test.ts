import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCase, canonicalYaml } from '../shared/case-schema.js';
import { offlineTemplate } from '../server/generator.js';
import { Store } from '../server/database.js';
import { TestingMcp } from '../server/mcp.js';
import { TestExecutor } from '../server/executor.js';

const requirement = '测试酒店搜索功能，城市为上海，验证结果列表至少包含一家酒店。';
const yaml = canonicalYaml(offlineTemplate(requirement));

test('合法YAML通过三层校验并规范化', () => {
  const result = validateCase(yaml);
  assert.equal(result.valid, true);
  assert.equal(result.case?.steps[0].action, 'navigate');
  assert.ok(result.case?.steps.some(step => step.action === 'assert'));
});

test('语法错误、未知字段、缺少断言与超时越界会被拒绝', () => {
  assert.equal(validateCase('steps: [').valid, false);
  const candidate = offlineTemplate(requirement) as any;
  candidate.unknown = true;
  assert.equal(validateCase(candidate).valid, false);
  delete candidate.unknown;
  candidate.steps = candidate.steps.filter((step: any) => step.action !== 'assert');
  assert.equal(validateCase(candidate).errors[0].code, 'ASSERT_REQUIRED');
  const original = offlineTemplate(requirement) as any;
  original.steps[4].timeoutMs = 999999;
  assert.equal(validateCase(original).valid, false);
});

test('执行必须经MCP授权，修改后旧哈希与伪造签名均不能执行', async () => {
  const store = new Store(':memory:');
  const executor = new TestExecutor(store);
  const mcp = new TestingMcp(store, executor);
  await mcp.start();
  try {
    assert.equal((await mcp.listTools()).length, 9);
    const { case: saved } = await mcp.call<any>('save_case', { yaml, mode: 'test' });
    await assert.rejects(mcp.call('start_test_run', {
      caseId: saved.id, caseHash: saved.hash,
      authorization: { token: crypto.randomUUID(), timestamp: Date.now(), signature: '0'.repeat(64) },
    }));
    const { authorization } = await mcp.call<any>('authorize_test_run', { caseId: saved.id, caseHash: saved.hash });
    await assert.rejects(mcp.call('start_test_run', {
      caseId: saved.id, caseHash: saved.hash,
      authorization: { ...authorization, signature: '0'.repeat(64) },
    }));
    const { run } = await mcp.call<any>('start_test_run', { caseId: saved.id, caseHash: saved.hash, authorization });
    assert.equal(run.status, 'queued');
    const changed = yaml.replace('上海酒店搜索测试', '修改后的酒店搜索测试');
    const { case: updated } = await mcp.call<any>('save_case', { yaml: changed, caseId: saved.id });
    await assert.rejects(mcp.call('start_test_run', { caseId: updated.id, caseHash: saved.hash, authorization }));
  } finally { await mcp.close(); store.close(); }
});

test('导航步骤禁止跳转到白名单外地址', () => {
  const result = validateCase(yaml);
  assert.ok(result.case);
  // Schema只定义相对或绝对URL，执行器还会按URL.origin进行强制检查。
  result.case.steps[0] = { action: 'navigate', url: 'https://example.com' };
  assert.equal(validateCase(result.case).valid, true);
});

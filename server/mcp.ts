import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { Store } from './database.js';
import { TestExecutor } from './executor.js';
import { validateCase } from '../shared/case-schema.js';

export class TestingMcp {
  private client?: Client;
  private tasks = new Set<Promise<void>>();
  constructor(private store: Store, private executor: TestExecutor) {}

  async start() {
    const server = new McpServer({ name: 'web-test-assistant', version: '1.0.0' });
    const result = (data: unknown) => ({
      content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
      structuredContent: data as Record<string, unknown>,
    });
    const handle = (fn: () => unknown | Promise<unknown>) => Promise.resolve().then(fn).then(result).catch(error => ({
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify({ error: error instanceof Error ? error.message : String(error), details: (error as any).details }) }],
    }));
    server.registerTool('list_projects', {
      title: '查询测试项目', description: '获取被测项目、环境和允许访问的站点白名单',
      inputSchema: {}, annotations: { readOnlyHint: true },
    }, () => handle(() => ({ projects: this.store.listProjects() })));
    server.registerTool('get_case', {
      title: '查询测试用例', description: '按ID查询结构化YAML用例和内容哈希',
      inputSchema: { caseId: z.string().uuid().optional() }, annotations: { readOnlyHint: true },
    }, ({ caseId }) => handle(() => caseId ? { case: this.store.getCase(caseId) } : { cases: this.store.listCases() }));
    server.registerTool('validate_case', {
      title: '校验测试用例', description: '检查YAML语法、Schema结构和必要业务约束',
      inputSchema: { yaml: z.string().min(1).max(50000) }, annotations: { readOnlyHint: true },
    }, ({ yaml }) => handle(() => ({ validation: validateCase(yaml) })));
    server.registerTool('save_case', {
      title: '保存测试用例', description: '校验通过后保存用例快照，已有ID时创建新版本内容',
      inputSchema: { yaml: z.string().min(1).max(50000), caseId: z.string().uuid().optional(), mode: z.string().max(50).default('manual') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, ({ yaml, caseId, mode }) => handle(() => ({ case: this.store.saveCase(yaml, mode, caseId) })));
    server.registerTool('authorize_test_run', {
      title: '确认执行授权', description: '用户预览后确认，将授权与用例哈希及环境绑定，10分钟有效',
      inputSchema: { caseId: z.string().uuid(), caseHash: z.string().length(64) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, ({ caseId, caseHash }) => handle(() => ({ authorization: this.store.authorize(caseId, caseHash) })));
    server.registerTool('start_test_run', {
      title: '提交测试执行', description: '验证用户授权后，以已确认的用例快照创建执行任务',
      inputSchema: {
        caseId: z.string().uuid(), caseHash: z.string().length(64),
        authorization: z.object({ token: z.string().uuid(), timestamp: z.number().int(), signature: z.string().length(64) }),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, ({ caseId, caseHash, authorization }) => handle(() => {
      const run = this.store.startRun(caseId, caseHash, authorization);
      // 任务不阻塞MCP响应，状态通过查询工具获取。
      const task = new Promise<void>(resolve => setImmediate(resolve)).then(() => this.executor.execute(run.id)).then(() => undefined).catch(error => {
        this.store.updateRun(run.id, { status: 'error', finishedAt: new Date().toISOString(), error: String(error) });
      });
      this.tasks.add(task);
      void task.finally(() => this.tasks.delete(task));
      return { run };
    }));
    server.registerTool('get_run_status', {
      title: '查询执行状态', description: '查询排队、运行、成功、失败或取消状态',
      inputSchema: { runId: z.string().uuid().optional() }, annotations: { readOnlyHint: true },
    }, ({ runId }) => handle(() => runId ? { run: this.store.getRun(runId) } : { runs: this.store.listRuns() }));
    server.registerTool('get_run_report', {
      title: '查询测试报告', description: '返回执行快照、步骤结果、截图、断言与首个失败位置',
      inputSchema: { runId: z.string().uuid() }, annotations: { readOnlyHint: true },
    }, ({ runId }) => handle(() => {
      const run = this.store.getRun(runId);
      if (!run) throw new Error('执行任务不存在');
      return { report: { ...run, firstFailedStep: run.steps.find((step: any) => step.status === 'failed') || null } };
    }));
    server.registerTool('cancel_test_run', {
      title: '取消测试执行', description: '请求在当前步骤结束后取消排队或运行中的任务',
      inputSchema: { runId: z.string().uuid() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    }, ({ runId }) => handle(() => {
      const run = this.store.getRun(runId);
      if (!run) throw new Error('执行任务不存在');
      if (run.status === 'queued') this.store.updateRun(runId, { status: 'cancelled', finishedAt: new Date().toISOString(), cancelRequested: true });
      else if (run.status === 'running') this.store.updateRun(runId, { cancelRequested: true });
      return { run: this.store.getRun(runId) };
    }));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    this.client = new Client({ name: 'assistant-orchestrator', version: '1.0.0' }, { capabilities: {} });
    await Promise.all([server.connect(serverTransport), this.client.connect(clientTransport)]);
  }

  async listTools() { return (await this.getClient().listTools()).tools; }
  async call<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const response = await this.getClient().callTool({ name, arguments: args }) as any;
    const text = response.content.find((item: any) => item.type === 'text')?.text || '{}';
    const data = JSON.parse(text as string);
    if (response.isError) {
      const error = new Error(data.error || 'MCP工具调用失败') as Error & { details?: unknown };
      error.details = data.details;
      throw error;
    }
    return data as T;
  }
  private getClient() {
    if (!this.client) throw new Error('MCP服务尚未启动');
    return this.client;
  }
  async close() { await Promise.all([...this.tasks]); await this.client?.close(); }
}

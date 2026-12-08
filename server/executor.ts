import { chromium, type Page, type Locator } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validateCase, type TestCase, type TestStep } from '../shared/case-schema.js';
import { Store, type RunStatus, type StepResult } from './database.js';
import { checkChromium } from './browser-check.js';

export interface SemanticDriver {
  input(page: Page, target: string, value: string): Promise<void>;
  click(page: Page, target: string): Promise<void>;
  waitFor(page: Page, target: string, timeoutMs: number): Promise<void>;
  assert(page: Page, condition: string): Promise<boolean>;
}

/** 可选AI适配器。主流程默认不依赖它，保证无模型环境也能复现。 */
export class MidsceneDriver implements SemanticDriver {
  private agentPromise?: Promise<any>;
  private async agent(page: Page) {
    if (!process.env.LLM_API_KEY) throw new Error('语义定位需要配置LLM_API_KEY；或在用例中提供确定性selector');
    if (!this.agentPromise) {
      this.agentPromise = (async () => {
        let midscene: any;
        try { midscene = await import('@midscene/web/playwright' as string); }
        catch { throw new Error('未安装@midscene/web。请安装并配置对应版本，或提供selector使用确定性执行'); }
        const options = {
          model: process.env.LLM_MODEL || 'gpt-4o-mini',
          apiKey: process.env.LLM_API_KEY,
          baseURL: process.env.LLM_BASE_URL,
        };
        if (typeof midscene.PlaywrightAgent === 'function') return new midscene.PlaywrightAgent(page, options);
        if (typeof midscene.AgentOverChromeBridge === 'function') return new midscene.AgentOverChromeBridge(options);
        throw new Error('当前Midscene版本未提供可用的PlaywrightAgent接口');
      })();
    }
    return this.agentPromise;
  }
  async input(page: Page, target: string, value: string) { await (await this.agent(page)).aiInput(target, value); }
  async click(page: Page, target: string) { await (await this.agent(page)).aiTap(target); }
  async waitFor(page: Page, target: string, timeoutMs: number) { await (await this.agent(page)).aiWaitFor(target, { timeoutMs }); }
  async assert(page: Page, condition: string) { return Boolean(await (await this.agent(page)).aiAssert(condition)); }
}

export class TestExecutor {
  constructor(private store: Store, private semantic: SemanticDriver = new MidsceneDriver()) {}

  async execute(runId: string) {
    const run = this.store.getRun(runId);
    if (!run || run.status !== 'queued') throw new Error('只有排队中的任务可以执行');
    const validation = validateCase(run.caseSnapshot);
    if (!validation.valid || !validation.case) throw new Error('用例快照不合法');
    const project = this.store.listProjects().find(item => item.baseUrl === run.baseUrl);
    if (!project) throw new Error('执行项目不存在');
    const testCase = validation.case;
    const origin = new URL(run.baseUrl).origin;
    if (!project.allowedOrigins.includes(origin)) throw new Error('目标站点不在白名单内');
    const artifactDir = resolve(process.env.ARTIFACTS_DIR || './data/artifacts', runId);
    await mkdir(artifactDir, { recursive: true });
    this.store.updateRun(runId, { status: 'running', startedAt: new Date().toISOString() });
    const browserCheck = checkChromium();
    if (!browserCheck.available) {
      this.store.updateRun(runId, {
        status: 'error',
        finishedAt: new Date().toISOString(),
        error: `未安装 Chromium 浏览器，无法执行。请先运行：${browserCheck.hint}`,
      });
      return this.store.getRun(runId);
    }
    const browser = await chromium.launch({ headless: true });
    let status: RunStatus = 'passed';
    let fatalError: string | undefined;
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: false });
      const page = await context.newPage();
      page.setDefaultTimeout(project.settings.defaultTimeoutMs || 10000);
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      for (let index = 0; index < testCase.steps.length; index++) {
        const latest = this.store.getRun(runId);
        if (latest.cancelRequested) { status = 'cancelled'; break; }
        const step = testCase.steps[index];
        const startedAt = new Date().toISOString();
        const start = Date.now();
        const result: StepResult = {
          index, action: step.action, description: describeStep(step), status: 'passed',
          startedAt, durationMs: 0,
        };
        try {
          await this.performStep(page, step, origin, result);
          result.screenshot = `/artifacts/${runId}/step-${String(index + 1).padStart(2, '0')}.png`;
          await page.screenshot({ path: resolve(artifactDir, `step-${String(index + 1).padStart(2, '0')}.png`), fullPage: true });
        } catch (error) {
          result.status = 'failed';
          result.error = error instanceof Error ? error.message : String(error);
          result.screenshot = `/artifacts/${runId}/step-${String(index + 1).padStart(2, '0')}.png`;
          await page.screenshot({ path: resolve(artifactDir, `step-${String(index + 1).padStart(2, '0')}.png`), fullPage: true }).catch(() => {});
          status = step.action === 'assert' ? 'failed' : 'error';
        }
        result.durationMs = Date.now() - start;
        this.store.saveStep(runId, index, result);
        if (result.status === 'failed') break;
      }
      if (status === 'passed' && errors.length) {
        status = 'error';
        fatalError = `页面脚本异常：${errors.join('；')}`;
      }
    } catch (error) {
      status = 'error';
      fatalError = error instanceof Error ? error.message : String(error);
    } finally {
      await browser.close();
      this.store.updateRun(runId, { status, finishedAt: new Date().toISOString(), error: fatalError });
    }
    return this.store.getRun(runId);
  }

  private async performStep(page: Page, step: TestStep, origin: string, result: StepResult) {
    if (step.action === 'navigate') {
      const url = new URL(step.url, origin);
      if (url.origin !== origin) throw new Error(`禁止访问白名单外地址：${url.origin}`);
      await page.goto(url.href, { waitUntil: 'domcontentloaded' });
      result.actual = page.url();
      return;
    }
    if (step.action === 'scroll') { await page.mouse.wheel(0, 500); return; }
    if (step.action === 'extract') {
      const text = step.selector ? await page.locator(step.selector).first().innerText() : await page.locator('body').innerText();
      result.actual = text.slice(0, 1000);
      return;
    }
    if (step.action === 'input') {
      if (step.selector) await page.locator(step.selector).fill(step.value);
      else await this.semantic.input(page, step.target, step.value);
      result.actual = step.value;
      return;
    }
    if (step.action === 'click') {
      if (step.selector) await page.locator(step.selector).click();
      else await this.semantic.click(page, step.target);
      return;
    }
    if (step.action === 'waitFor') {
      if (step.selector) await page.locator(step.selector).first().waitFor({ state: 'visible', timeout: step.timeoutMs });
      else await this.semantic.waitFor(page, step.target, step.timeoutMs);
      result.actual = '目标已出现';
      return;
    }
    if (step.action === 'assert') {
      result.expected = step.expected === undefined ? step.condition : String(step.expected);
      if (!step.selector) {
        const ok = await this.semantic.assert(page, step.condition);
        result.actual = ok ? '语义断言通过' : '语义断言未通过';
        if (!ok) throw new Error(`断言失败：${step.condition}`);
        return;
      }
      const locator = page.locator(step.selector);
      const count = await locator.count();
      result.actual = `匹配元素${count}个`;
      if (typeof step.expected === 'string' && step.expected.startsWith('min:')) {
        const minimum = Number(step.expected.slice(4));
        if (count < minimum) throw new Error(`期望至少${minimum}个匹配元素，实际${count}个`);
        result.actual = `${count}个元素，满足至少${minimum}个`;
      } else if (step.expected !== undefined) {
        const actual = (await locator.first().innerText()).trim();
        result.actual = actual;
        if (!actual.includes(String(step.expected))) throw new Error(`期望包含“${step.expected}”，实际为“${actual}”`);
      } else if (count === 0 || !(await locator.first().isVisible())) {
        throw new Error(`断言目标不可见：${step.condition}`);
      }
    }
  }
}

function describeStep(step: TestStep) {
  if (step.description) return step.description;
  switch (step.action) {
    case 'navigate': return `访问 ${step.url}`;
    case 'input': return `在${step.target}输入${step.value}`;
    case 'click': return `点击${step.target}`;
    case 'waitFor': return `等待${step.target}`;
    case 'assert': return `验证：${step.condition}`;
    case 'scroll': return '滚动页面';
    case 'extract': return `提取${step.target}并保存为${step.saveAs}`;
  }
}

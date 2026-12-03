import { canonicalYaml, validateCase, type TestCase, type TestStep, type ValidationError } from '../shared/case-schema.js';

export type GenerationMode = 'llm' | 'offline-template';
export type GenerationResult = {
  yaml: string; mode: GenerationMode; attempts: number;
  feedback: string[]; limitations?: string;
};

export async function generateCase(requirement: string): Promise<GenerationResult> {
  if (!process.env.LLM_API_KEY) {
    const candidate = offlineTemplate(requirement);
    return {
      yaml: canonicalYaml(candidate), mode: 'offline-template', attempts: 0,
      feedback: ['当前未配置LLM_API_KEY，使用预置演示模板；不是大模型生成结果。'],
      limitations: '离线模板覆盖酒店搜索、登录成功/失败、表单验证场景。研究实验请配置模型API。',
    };
  }
  return generateWithLlm(requirement);
}

function base(requirement: string, name: string, steps: TestStep[]): TestCase {
  return {
    schemaVersion: '1.0', name, projectId: 'demo-hotel', requirement,
    preconditions: ['演示网站已启动，测试账号已预置'], steps,
  };
}

export function offlineTemplate(requirement: string) {
  const city = requirement.match(/(?:城市|目的地)(?:为|是|：|:)?[“\"']?([\u4e00-\u9fff]{2,10}?)(?=[，,。\s]|$)/)?.[1] || '上海';
  const isLogin = /登录/.test(requirement);
  const isFailure = /失败|错误密码|异常/.test(requirement);
  const isForm = /表单|必填|预订|提交/.test(requirement) && !/登录/.test(requirement);
  if (isLogin) {
    return base(requirement, isFailure ? '错误密码登录失败测试' : '正确账号登录成功测试', [
      { action: 'navigate', url: '/demo/login.html' },
      { action: 'input', selector: '#username', target: '用户名', value: 'student' },
      { action: 'input', selector: '#password', target: '密码', value: isFailure ? 'wrong-password' : 'test123456' },
      { action: 'click', selector: '#login-submit', target: '登录按钮' },
      { action: 'waitFor', selector: '#message', target: '登录结果提示', timeoutMs: 5000 },
      isFailure
        ? { action: 'assert', selector: '#message', condition: '显示用户名或密码错误', expected: '用户名或密码错误' }
        : { action: 'assert', selector: '#message', condition: '显示登录成功', expected: '登录成功' },
    ]);
  }
  if (isForm) {
    return base(requirement, '酒店预订必填项校验测试', [
      { action: 'navigate', url: '/demo/booking.html?hotel=1' },
      { action: 'click', selector: '#booking-submit', target: '提交预订按钮' },
      { action: 'waitFor', selector: '#message', target: '表单错误提示', timeoutMs: 5000 },
      { action: 'assert', selector: '#guest-name:invalid', condition: '姓名字段触发必填校验' },
    ]);
  }
  return base(requirement, `${city}酒店搜索测试`, [
    { action: 'navigate', url: '/demo/index.html' },
    { action: 'input', selector: '#city', target: '城市输入框', value: city },
    { action: 'input', selector: '#checkin', target: '入住日期', value: '2026-12-01' },
    { action: 'input', selector: '#checkout', target: '离店日期', value: '2026-12-03' },
    { action: 'click', selector: '#search-submit', target: '搜索按钮' },
    { action: 'waitFor', selector: '#results', target: '酒店搜索结果列表', timeoutMs: 5000 },
    { action: 'assert', selector: '#results .hotel-card', condition: '搜索结果列表至少包含一家酒店', expected: 'min:1' },
  ]);
}

async function generateWithLlm(requirement: string): Promise<GenerationResult> {
  const feedback: string[] = [];
  let previousErrors: ValidationError[] = [];
  let lastYaml = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const prompt = buildPrompt(requirement, previousErrors);
    const response = await fetch(`${(process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.LLM_API_KEY}` },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || 'gpt-4o-mini', temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: '你是Web UI测试用例生成器。只输出JSON，不输出Markdown、解释或代码。不得编造需求未提供的业务规则。' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error(`模型API返回${response.status}：${(await response.text()).slice(0, 300)}`);
    const payload = await response.json() as { choices?: { message?: { content?: string } }[] };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error('模型未返回候选内容');
    lastYaml = content;
    const validation = validateCase(content);
    if (validation.valid && validation.case) {
      return { yaml: canonicalYaml(validation.case), mode: 'llm', attempts: attempt, feedback };
    }
    previousErrors = validation.errors;
    feedback.push(...validation.errors.map(error => `${error.path}: ${error.message}`));
  }
  throw new Error(`模型经过2次校验反馈后仍未生成合法用例。最后错误：${previousErrors.map(e => e.message).join('；')}。候选内容：${lastYaml.slice(0, 300)}`);
}

function buildPrompt(requirement: string, errors: ValidationError[]) {
  return `将以下测试需求转为结构化JSON用例，严格使用指定动作，不允许执行任意代码。

需求：${requirement}

顶层字段：schemaVersion="1.0"、name、projectId="demo-hotel"、requirement、preconditions（数组）、steps（数组）。
第一步必须是navigate，url只允许从/demo/index.html、/demo/login.html、/demo/booking.html?hotel=1中选择。
至少一条assert。步骤只能是：
navigate {action,url}
input {action,target,value,selector}
click {action,target,selector}
waitFor {action,target,selector,timeoutMs}
assert {action,condition,selector?,expected?}
scroll {action,target?}
extract {action,target,selector?,saveAs}

演示页面已知定位器：#city、#checkin、#checkout、#search-submit、#results、#results .hotel-card；
#username、#password、#login-submit、#message；#guest-name、#phone、#booking-submit。
测试账号student/test123456只在需求要求登录成功场景时使用。
${errors.length ? `上次候选未通过校验，请修正这些错误：${JSON.stringify(errors)}` : ''}`;
}

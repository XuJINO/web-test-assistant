export type Project = {
  id: string;
  name: string;
  baseUrl: string;
  allowedOrigins: string[];
  settings: Record<string, unknown>;
};

export type CaseRecord = {
  id: string;
  projectId: string;
  name: string;
  yaml: string;
  hash: string;
  requirement: string;
  generationMode: string;
  createdAt: string;
  updatedAt: string;
};

export type StepResult = {
  index: number;
  action: string;
  description: string;
  status: 'passed' | 'failed' | 'skipped';
  startedAt: string;
  durationMs: number;
  actual?: string;
  expected?: string;
  screenshot?: string;
  error?: string;
};

export type Run = {
  id: string;
  status: string;
  caseId: string;
  caseHash: string;
  baseUrl: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  cancelRequested?: boolean;
  steps?: StepResult[];
};

export type ValidationError = {
  path: string;
  message: string;
  code?: string;
};

export type Validation = {
  valid?: boolean;
  errors: ValidationError[];
};

export type McpTool = {
  name: string;
  description?: string;
};

export type GenerateResult = {
  yaml: string;
  mode: string;
  attempts: number;
  feedback: string[];
};

export const STATUS_NAMES: Record<string, string> = {
  queued: '排队中',
  running: '运行中',
  passed: '通过',
  failed: '断言失败',
  error: '执行异常',
  cancelled: '已取消',
};

export const SUGGESTIONS: string[] = [
  '测试酒店搜索功能，城市为上海，输入入住和离店日期，点击搜索，验证结果列表至少包含一家酒店。',
  '测试登录功能，输入正确的用户名student和密码test123456，验证登录成功。',
  '测试异常登录，输入错误密码，验证显示用户名或密码错误。',
  '测试酒店预订表单必填项，不填写姓名直接提交，验证必填校验生效。',
];

export const DEFAULT_REQUIREMENT =
  '测试酒店搜索功能，城市为上海，输入入住和离店日期，点击搜索，验证结果列表至少包含一家酒店。';

export function formatTime(value?: string) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';
}

export function suggestionLabel(text: string) {
  if (text.includes('登录')) return '登录场景';
  if (text.includes('表单')) return '表单场景';
  return '搜索场景';
}

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { api } from './api';

type CaseRecord = { id: string; name: string; yaml: string; hash: string; requirement: string; generationMode: string };
type Run = { id: string; status: string; caseId: string; caseHash: string; baseUrl: string; createdAt: string; startedAt?: string; finishedAt?: string; error?: string; steps?: any[] };

const projects = ref<any[]>([]);
const cases = ref<CaseRecord[]>([]);
const runs = ref<Run[]>([]);
const tools = ref<any[]>([]);
const selectedCaseId = ref('');
const selectedRunId = ref('');
const report = ref<Run | null>(null);
const requirement = ref('测试酒店搜索功能，城市为上海，输入入住和离店日期，点击搜索，验证结果列表至少包含一家酒店。');
const yaml = ref('');
const validation = ref<any>(null);
const mode = ref('');
const feedback = ref<string[]>([]);
const busy = ref('');
const notice = ref('');
const error = ref('');
const confirmed = ref(false);
const dirty = computed(() => !selectedCaseId.value || yaml.value !== cases.value.find(item => item.id === selectedCaseId.value)?.yaml);
const activeCase = computed(() => cases.value.find(item => item.id === selectedCaseId.value));
const firstFailed = computed(() => report.value?.steps?.find(step => step.status === 'failed'));
const statusNames: Record<string, string> = { queued: '排队中', running: '运行中', passed: '通过', failed: '断言失败', error: '执行异常', cancelled: '已取消' };
const suggestions = [
  '测试酒店搜索功能，城市为上海，输入入住和离店日期，点击搜索，验证结果列表至少包含一家酒店。',
  '测试登录功能，输入正确的用户名student和密码test123456，验证登录成功。',
  '测试异常登录，输入错误密码，验证显示用户名或密码错误。',
  '测试酒店预订表单必填项，不填写姓名直接提交，验证必填校验生效。',
];
let timer: ReturnType<typeof setInterval> | undefined;

async function load() {
  const [projectData, caseData, runData, toolData] = await Promise.all([
    api('/api/projects'), api('/api/cases'), api('/api/runs'), api('/api/tools'),
  ]);
  projects.value = projectData.projects;
  cases.value = caseData.cases;
  runs.value = runData.runs;
  tools.value = toolData.tools;
  if (report.value) {
    const updated = await api(`/api/runs/${report.value.id}/report`);
    report.value = updated.report;
  }
}
async function guarded(action: () => Promise<void>, busyName = '') {
  error.value = ''; notice.value = ''; busy.value = busyName;
  try { await action(); }
  catch (e: any) { error.value = e.message; if (e.details) validation.value = { errors: e.details }; }
  finally { busy.value = ''; }
}
async function generate() {
  await guarded(async () => {
    const data = await api('/api/generate', { method: 'POST', body: JSON.stringify({ requirement: requirement.value }) });
    yaml.value = data.yaml; mode.value = data.mode; feedback.value = data.feedback;
    validation.value = null; selectedCaseId.value = ''; confirmed.value = false;
    notice.value = data.mode === 'llm' ? `大模型已生成候选，经过${data.attempts}次生成/修正` : '当前为离线模板结果；配置模型API后可开展生成对照实验';
  }, 'generate');
}
async function check() {
  await guarded(async () => {
    const data = await api('/api/cases/validate', { method: 'POST', body: JSON.stringify({ yaml: yaml.value }) });
    validation.value = data.validation;
    if (data.validation.valid) notice.value = '语法、结构和语义校验通过；仍需实际执行验证';
  }, 'validate');
}
async function save() {
  await guarded(async () => {
    const data = await api('/api/cases', { method: 'POST', body: JSON.stringify({ yaml: yaml.value, caseId: selectedCaseId.value || undefined, mode: mode.value || 'manual' }) });
    await load(); selectCase(data.case.id); confirmed.value = false;
    const checked = await api('/api/cases/validate', { method: 'POST', body: JSON.stringify({ yaml: yaml.value }) });
    validation.value = checked.validation;
    notice.value = '用例已保存为不可变执行快照来源';
  }, 'save');
}
function selectCase(id: string) {
  selectedCaseId.value = id;
  const item = cases.value.find(testCase => testCase.id === id);
  if (item) { yaml.value = item.yaml; requirement.value = item.requirement; mode.value = item.generationMode; }
  validation.value = null; confirmed.value = false; error.value = '';
}
async function runCase() {
  await guarded(async () => {
    if (!activeCase.value || dirty.value) throw new Error('请先保存当前YAML，再确认执行');
    const authData = await api('/api/runs/authorize', { method: 'POST', body: JSON.stringify({ caseId: activeCase.value.id, caseHash: activeCase.value.hash }) });
    const data = await api('/api/runs', { method: 'POST', body: JSON.stringify({ caseId: activeCase.value.id, caseHash: activeCase.value.hash, authorization: authData.authorization }) });
    confirmed.value = true; selectedRunId.value = data.run.id;
    notice.value = '执行已提交，正在采集步骤截图与断言结果';
    await load(); await viewReport(data.run.id);
  }, 'run');
}
async function viewReport(id: string) {
  selectedRunId.value = id;
  const data = await api(`/api/runs/${id}/report`); report.value = data.report;
}
async function cancelRun(id: string) {
  await guarded(async () => { await api(`/api/runs/${id}/cancel`, { method: 'POST' }); await load(); if (report.value) await viewReport(report.value.id); });
}
function formatTime(value?: string) { return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'; }
onMounted(async () => {
  await guarded(load);
  timer = setInterval(() => { if (!busy.value) void load().catch(() => {}); }, 2500);
});
onUnmounted(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand"><span class="brand-mark">T</span><div><strong>TestFlow</strong><small>WEB UI 自动化测试助手</small></div></div>
      <nav><a class="active" href="#workspace">测试工作台</a><a href="#reports">执行报告 <span>{{ runs.length }}</span></a><a href="/demo/" target="_blank">被测演示网站 ↗</a></nav>
      <div class="project-card"><span class="eyebrow">当前项目</span><strong>{{ projects[0]?.name || '酒店预订演示系统' }}</strong><small><i></i> 本地隔离环境</small></div>
      <div class="sidebar-foot">结构化用例 · MCP受控执行<br>本科毕业设计主体系统</div>
    </aside>

    <main class="main">
      <header class="topbar"><div><p class="eyebrow">TEST WORKSPACE</p><h1>把测试需求变成可验证的结果</h1></div><span class="environment">Node.js · MCP · Playwright</span></header>
      <div v-if="error" class="alert error-alert"><strong>操作未完成</strong>{{ error }}</div>
      <div v-if="notice" class="alert success-alert">{{ notice }}</div>

      <section id="workspace" class="workspace-grid">
        <div class="editor-column">
          <div class="panel requirement-panel">
            <div class="section-heading"><span class="step-number">01</span><div><h2>描述测试需求</h2><p>用自然语言说明测试目标和预期结果</p></div></div>
            <textarea v-model="requirement" class="requirement-input" rows="4" placeholder="例如：测试酒店搜索，城市为上海，验证至少返回一家酒店"></textarea>
            <div class="suggestions"><button v-for="text in suggestions" :key="text" @click="requirement = text">{{ text.includes('登录') ? '登录场景' : text.includes('表单') ? '表单场景' : '搜索场景' }}</button></div>
            <div class="button-row"><button class="primary" :disabled="!!busy" @click="generate">{{ busy === 'generate' ? '正在生成…' : '生成候选用例' }}</button><span v-if="mode" class="mode">{{ mode === 'llm' ? '大语言模型生成' : '离线演示模板' }}</span></div>
            <p v-for="item in feedback" :key="item" class="feedback">{{ item }}</p>
          </div>

          <div class="panel yaml-panel">
            <div class="section-heading"><span class="step-number">02</span><div><h2>校验与编辑用例</h2><p>YAML是模型与执行器之间的受控中间表示</p></div><select :value="selectedCaseId" @change="selectCase(($event.target as HTMLSelectElement).value)"><option value="">新用例</option><option v-for="item in cases" :value="item.id" :key="item.id">{{ item.name }}</option></select></div>
            <textarea v-model="yaml" class="yaml-input" spellcheck="false" placeholder="生成或粘贴YAML用例，第一步为navigate，至少包含一条assert" @input="confirmed = false"></textarea>
            <div class="validation-bar"><span :class="['status-dot', validation?.valid ? 'ok' : validation ? 'bad' : '']"></span><span v-if="!validation">尚未校验</span><span v-else-if="validation.valid">结构合法，可保存并确认执行</span><span v-else>发现 {{ validation.errors.length }} 项问题</span><span v-if="dirty && selectedCaseId" class="unsaved">有未保存修改</span></div>
            <div v-if="validation && !validation.valid" class="validation-errors"><div v-for="item in validation.errors" :key="item.path + item.message"><code>{{ item.path }}</code>{{ item.message }}</div></div>
            <div class="button-row"><button :disabled="!!busy" @click="check">校验YAML</button><button class="primary" :disabled="!!busy || !yaml" @click="save">保存用例</button><button class="run-button" :disabled="!!busy || !selectedCaseId || dirty || !validation?.valid" @click="runCase">{{ busy === 'run' ? '正在提交…' : '确认并执行 →' }}</button></div>
            <p class="microcopy">执行前会绑定当前用例哈希与环境，修改后需重新保存和确认。</p>
          </div>
        </div>

        <div class="report-column">
          <section class="panel flow-panel"><div class="section-heading"><span class="step-number">03</span><div><h2>受控执行</h2><p>真实MCP客户端 / 服务端工具链</p></div></div><div class="flow"><span>生成</span><b>→</b><span>校验</span><b>→</b><span>确认</span><b>→</b><span>执行</span></div><div class="tool-count"><strong>{{ tools.length }}</strong><span>个MCP工具已注册</span></div><div class="tool-list"><span v-for="tool in tools" :key="tool.name">{{ tool.name }}</span></div></section>

          <section id="reports" class="panel report-panel">
            <div class="section-heading"><div><h2>执行报告</h2><p>截图、日志与结果可追溯</p></div><span v-if="report" :class="['run-status', report.status]">{{ statusNames[report.status] || report.status }}</span></div>
            <div v-if="!report" class="empty-report"><div class="report-icon">✓</div><h3>等待第一次测试执行</h3><p>保存并确认一条用例后，这里将展示每一步的真实执行证据。</p></div>
            <template v-else>
              <div class="report-meta"><span>任务 {{ report.id.slice(0, 8) }}</span><span>{{ formatTime(report.startedAt || report.createdAt) }}</span><span>{{ report.baseUrl }}</span></div>
              <div v-if="firstFailed" class="failure-box"><strong>首个失败步骤：{{ firstFailed.index + 1 }}</strong><p>{{ firstFailed.error }}</p></div>
              <div v-if="report.error" class="failure-box">{{ report.error }}</div>
              <button v-if="report.status === 'running' || report.status === 'queued'" @click="cancelRun(report.id)">取消任务</button>
              <div class="steps"><article v-for="step in report.steps" :key="step.index" class="step-result"><div class="step-line"><span :class="['step-status', step.status]">{{ step.status === 'passed' ? '✓' : '×' }}</span><div><strong>{{ step.index + 1 }}. {{ step.description }}</strong><small>{{ step.action }} · {{ step.durationMs }}ms</small></div></div><p v-if="step.expected">预期：{{ step.expected }}<br>实际：{{ step.actual }}</p><p v-else-if="step.actual">{{ step.actual }}</p><p v-if="step.error" class="step-error">{{ step.error }}</p><a v-if="step.screenshot" :href="step.screenshot" target="_blank"><img :src="step.screenshot" :alt="`步骤${step.index + 1}执行截图`"></a></article></div>
              <p v-if="!report.steps?.length" class="empty-report">浏览器正在启动，步骤结果即将显示…</p>
            </template>
          </section>
        </div>
      </section>

      <section class="history panel"><div class="section-heading"><div><h2>最近执行</h2><p>点击任务查看对应快照与报告</p></div><button @click="guarded(load)">刷新</button></div><div class="table-wrap"><table><thead><tr><th>任务</th><th>状态</th><th>环境</th><th>创建时间</th><th></th></tr></thead><tbody><tr v-for="run in runs" :key="run.id" :class="{ selected: selectedRunId === run.id }"><td><code>{{ run.id.slice(0, 8) }}</code></td><td><span :class="['run-status', run.status]">{{ statusNames[run.status] || run.status }}</span></td><td>{{ run.baseUrl }}</td><td>{{ formatTime(run.createdAt) }}</td><td><button class="link" @click="viewReport(run.id)">查看报告</button></td></tr><tr v-if="!runs.length"><td colspan="5" class="empty-table">尚无执行记录</td></tr></tbody></table></div></section>
      <footer>大模型生成候选方案，程序负责约束，浏览器产生真实证据。离线模板仅用于无密钥环境演示。</footer>
    </main>
  </div>
</template>

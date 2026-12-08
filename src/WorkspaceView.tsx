import type { Run, StepResult, Validation, ValidationError } from './types';
import { STATUS_NAMES, SUGGESTIONS, formatTime, suggestionLabel } from './types';
import type { useWorkspace } from './useWorkspace';

type Workspace = ReturnType<typeof useWorkspace>;

function SectionHeading({
  step,
  title,
  subtitle,
  children,
}: {
  step?: string;
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="section-heading">
      {step ? <span className="step-number">{step}</span> : null}
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

function ValidationList({ errors }: { errors: ValidationError[] }) {
  return (
    <div className="validation-errors">
      {errors.map(item => (
        <div key={`${item.path}${item.message}`}>
          <code>{item.path}</code>
          {item.message}
        </div>
      ))}
    </div>
  );
}

function StepCard({ step }: { step: StepResult }) {
  return (
    <article className="step-result">
      <div className="step-line">
        <span className={`step-status ${step.status}`}>
          {step.status === 'passed' ? '✓' : '×'}
        </span>
        <div>
          <strong>
            {step.index + 1}. {step.description}
          </strong>
          <small>
            {step.action} · {step.durationMs}ms
          </small>
        </div>
      </div>
      {step.expected ? (
        <p>
          预期：{step.expected}
          <br />
          实际：{step.actual}
        </p>
      ) : step.actual ? (
        <p>{step.actual}</p>
      ) : null}
      {step.error ? <p className="step-error">{step.error}</p> : null}
      {step.screenshot ? (
        <a href={step.screenshot} target="_blank" rel="noreferrer">
          <img src={step.screenshot} alt={`步骤${step.index + 1}执行截图`} />
        </a>
      ) : null}
    </article>
  );
}

function ReportPanel({
  report,
  firstFailed,
  onCancel,
}: {
  report: Run | null;
  firstFailed: StepResult | undefined;
  onCancel: (id: string) => void;
}) {
  return (
    <section id="reports" className="panel report-panel">
      <div className="section-heading">
        <div>
          <h2>执行报告</h2>
          <p>截图、日志与结果可追溯</p>
        </div>
        {report ? (
          <span className={`run-status ${report.status}`}>
            {STATUS_NAMES[report.status] || report.status}
          </span>
        ) : null}
      </div>

      {!report ? (
        <div className="empty-report">
          <div className="report-icon">✓</div>
          <h3>等待第一次测试执行</h3>
          <p>保存并确认一条用例后，这里将展示每一步的真实执行证据。</p>
        </div>
      ) : (
        <>
          <div className="report-meta">
            <span>任务 {report.id.slice(0, 8)}</span>
            <span>{formatTime(report.startedAt || report.createdAt)}</span>
            <span>{report.baseUrl}</span>
          </div>
          {firstFailed ? (
            <div className="failure-box">
              <strong>首个失败步骤：{firstFailed.index + 1}</strong>
              <p>{firstFailed.error}</p>
            </div>
          ) : null}
          {report.error ? <div className="failure-box">{report.error}</div> : null}
          {report.status === 'running' || report.status === 'queued' ? (
            <button onClick={() => onCancel(report.id)}>取消任务</button>
          ) : null}
          <div className="steps">
            {(report.steps ?? []).map(step => (
              <StepCard key={step.index} step={step} />
            ))}
          </div>
          {!report.steps?.length ? (
            <p className="empty-report">浏览器正在启动，步骤结果即将显示…</p>
          ) : null}
        </>
      )}
    </section>
  );
}

export function WorkspaceView({
  state,
}: {
  state: Workspace;
}) {
  const {
    projects,
    cases,
    runs,
    tools,
    selectedCaseId,
    selectedRunId,
    report,
    requirement,
    yaml,
    validation,
    mode,
    feedback,
    busy,
    notice,
    error,
    dirty,
    firstFailed,
    browserHint,
    setRequirement,
    setYaml,
    setConfirmed,
    generate,
    check,
    save,
    selectCase,
    runCase,
    viewReport,
    cancelRun,
    refresh,
  } = state;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">T</span>
          <div>
            <strong>TestFlow</strong>
            <small>WEB UI 自动化测试助手</small>
          </div>
        </div>
        <nav>
          <a className="active" href="#workspace">
            测试工作台
          </a>
          <a href="#reports">
            执行报告 <span>{runs.length}</span>
          </a>
          <a href="/demo/" target="_blank" rel="noreferrer">
            被测演示网站 ↗
          </a>
        </nav>
        <div className="project-card">
          <span className="eyebrow">当前项目</span>
          <strong>{projects[0]?.name || '酒店预订演示系统'}</strong>
          <small>
            <i /> 本地隔离环境
          </small>
        </div>
        <div className="sidebar-foot">
          结构化用例 · MCP受控执行
          <br />
          本科毕业设计主体系统
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <p className="eyebrow">TEST WORKSPACE</p>
            <h1>把测试需求变成可验证的结果</h1>
          </div>
          <span className="environment">Node.js · MCP · Playwright</span>
        </header>

        {error ? (
          <div className="alert error-alert">
            <strong>操作未完成</strong>
            {error}
          </div>
        ) : null}
        {notice ? <div className="alert success-alert">{notice}</div> : null}
        {browserHint ? (
          <div className="alert error-alert">
            <strong>缺少浏览器</strong>
            {browserHint}
          </div>
        ) : null}

        <section id="workspace" className="workspace-grid">
          <div className="editor-column">
            <div className="panel requirement-panel">
              <SectionHeading
                step="01"
                title="描述测试需求"
                subtitle="用自然语言说明测试目标和预期结果"
              />
              <textarea
                className="requirement-input"
                rows={4}
                placeholder="例如：测试酒店搜索，城市为上海，验证至少返回一家酒店"
                value={requirement}
                onChange={event => setRequirement(event.target.value)}
              />
              <div className="suggestions">
                {SUGGESTIONS.map(text => (
                  <button key={text} onClick={() => setRequirement(text)}>
                    {suggestionLabel(text)}
                  </button>
                ))}
              </div>
              <div className="button-row">
                <button className="primary" disabled={Boolean(busy)} onClick={generate}>
                  {busy === 'generate' ? '正在生成…' : '生成候选用例'}
                </button>
                {mode ? (
                  <span className="mode">{mode === 'llm' ? '大语言模型生成' : '离线演示模板'}</span>
                ) : null}
              </div>
              {feedback.map(item => (
                <p key={item} className="feedback">
                  {item}
                </p>
              ))}
            </div>

            <div className="panel yaml-panel">
              <div className="section-heading">
                <span className="step-number">02</span>
                <div>
                  <h2>校验与编辑用例</h2>
                  <p>YAML是模型与执行器之间的受控中间表示</p>
                </div>
                <select value={selectedCaseId} onChange={event => selectCase(event.target.value)}>
                  <option value="">新用例</option>
                  {cases.map(item => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                className="yaml-input"
                spellCheck={false}
                placeholder="生成或粘贴YAML用例，第一步为navigate，至少包含一条assert"
                value={yaml}
                onChange={event => {
                  setYaml(event.target.value);
                  setConfirmed(false);
                }}
              />
              <div className="validation-bar">
                <span
                  className={`status-dot ${
                    validation?.valid ? 'ok' : validation ? 'bad' : ''
                  }`}
                />
                {!validation ? (
                  <span>尚未校验</span>
                ) : validation.valid ? (
                  <span>结构合法，可保存并确认执行</span>
                ) : (
                  <span>发现 {validation.errors.length} 项问题</span>
                )}
                {dirty && selectedCaseId ? <span className="unsaved">有未保存修改</span> : null}
              </div>
              {validation && !validation.valid ? (
                <ValidationList errors={validation.errors} />
              ) : null}
              <div className="button-row">
                <button disabled={Boolean(busy)} onClick={check}>
                  校验YAML
                </button>
                <button className="primary" disabled={Boolean(busy) || !yaml} onClick={save}>
                  保存用例
                </button>
                <button
                  className="run-button"
                  disabled={Boolean(busy) || !selectedCaseId || dirty || !validation?.valid}
                  onClick={runCase}
                >
                  {busy === 'run' ? '正在提交…' : '确认并执行 →'}
                </button>
              </div>
              <p className="microcopy">执行前会绑定当前用例哈希与环境，修改后需重新保存和确认。</p>
            </div>
          </div>

          <div className="report-column">
            <section className="panel flow-panel">
              <SectionHeading
                step="03"
                title="受控执行"
                subtitle="真实MCP客户端 / 服务端工具链"
              />
              <div className="flow">
                <span>生成</span>
                <b>→</b>
                <span>校验</span>
                <b>→</b>
                <span>确认</span>
                <b>→</b>
                <span>执行</span>
              </div>
              <div className="tool-count">
                <strong>{tools.length}</strong>
                <span>个MCP工具已注册</span>
              </div>
              <div className="tool-list">
                {tools.map(tool => (
                  <span key={tool.name}>{tool.name}</span>
                ))}
              </div>
            </section>

            <ReportPanel
              report={report}
              firstFailed={firstFailed}
              onCancel={cancelRun}
            />
          </div>
        </section>

        <section className="history panel">
          <div className="section-heading">
            <div>
              <h2>最近执行</h2>
              <p>点击任务查看对应快照与报告</p>
            </div>
            <button onClick={refresh}>刷新</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>任务</th>
                  <th>状态</th>
                  <th>环境</th>
                  <th>创建时间</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {runs.map(run => (
                  <tr key={run.id} className={selectedRunId === run.id ? 'selected' : undefined}>
                    <td>
                      <code>{run.id.slice(0, 8)}</code>
                    </td>
                    <td>
                      <span className={`run-status ${run.status}`}>
                        {STATUS_NAMES[run.status] || run.status}
                      </span>
                    </td>
                    <td>{run.baseUrl}</td>
                    <td>{formatTime(run.createdAt)}</td>
                    <td>
                      <button className="link" onClick={() => viewReport(run.id)}>
                        查看报告
                      </button>
                    </td>
                  </tr>
                ))}
                {!runs.length ? (
                  <tr>
                    <td colSpan={5} className="empty-table">
                      尚无执行记录
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <footer>
          大模型生成候选方案，程序负责约束，浏览器产生真实证据。离线模板仅用于无密钥环境演示。
        </footer>
      </main>
    </div>
  );
}

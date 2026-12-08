import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import {
  DEFAULT_REQUIREMENT,
  type CaseRecord,
  type GenerateResult,
  type McpTool,
  type Project,
  type Run,
  type Validation,
} from './types';

type ApiError = Error & { details?: unknown };

/** 与迁移前的 Vue 版一致的集中错误/提示/忙碌状态管理。 */
export function useWorkspace() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [tools, setTools] = useState<McpTool[]>([]);

  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [selectedRunId, setSelectedRunId] = useState('');
  const [report, setReport] = useState<Run | null>(null);

  // load() 需要读取最新报告 id，但不希望它成为 load 的依赖（否则轮询会被反复重建）。
  const reportIdRef = useRef('');
  reportIdRef.current = report?.id ?? '';

  const [requirement, setRequirement] = useState(DEFAULT_REQUIREMENT);
  const [yaml, setYaml] = useState('');
  const [validation, setValidation] = useState<Validation | null>(null);
  const [mode, setMode] = useState('');
  const [feedback, setFeedback] = useState<string[]>([]);

  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  // 未安装 Chromium 时执行必然失败，提前在界面提示，避免白跑一次任务。
  const [browserHint, setBrowserHint] = useState('');

  const activeCase = useMemo(
    () => cases.find(item => item.id === selectedCaseId),
    [cases, selectedCaseId],
  );

  const dirty = useMemo(
    () => !selectedCaseId || yaml !== activeCase?.yaml,
    [selectedCaseId, yaml, activeCase],
  );

  const firstFailed = useMemo(
    () => report?.steps?.find(step => step.status === 'failed'),
    [report],
  );

  const load = useCallback(async () => {
    const [projectData, caseData, runData, toolData, healthData] = await Promise.all([
      api('/api/projects'),
      api('/api/cases'),
      api('/api/runs'),
      api('/api/tools'),
      api('/api/health'),
    ]);
    const freshCases = caseData.cases as CaseRecord[];
    setProjects(projectData.projects as Project[]);
    setCases(freshCases);
    setRuns(runData.runs as Run[]);
    setTools(toolData.tools as McpTool[]);
    setBrowserHint(
      healthData.browserAvailable === false
        ? `未安装 Chromium 浏览器，执行会失败。请先运行：${healthData.browserHint}`
        : '',
    );

    // 报告存在时同步刷新，保持轮询期间步骤结果实时更新。
    const reportId = reportIdRef.current;
    if (reportId) {
      const updated = await api(`/api/runs/${reportId}/report`);
      setReport(updated.report as Run);
    }

    // 返回最新列表，供调用方在 setState 生效前同步使用。
    return freshCases;
  }, []);

  const guarded = useCallback(
    async (action: () => Promise<void>, busyName = '') => {
      setError('');
      setNotice('');
      setBusy(busyName);
      try {
        await action();
      } catch (e) {
        const err = e as ApiError;
        setError(err.message);
        if (err.details) setValidation({ errors: err.details as Validation['errors'] });
      } finally {
        setBusy('');
      }
    },
    [],
  );

  const selectCase = useCallback(
    (id: string, source?: CaseRecord[]) => {
      const list = source ?? cases;
      setSelectedCaseId(id);
      const item = list.find(testCase => testCase.id === id);
      if (item) {
        setYaml(item.yaml);
        setRequirement(item.requirement);
        setMode(item.generationMode);
      }
      setValidation(null);
      setConfirmed(false);
      setError('');
    },
    [cases],
  );

  const viewReport = useCallback(async (id: string) => {
    setSelectedRunId(id);
    const data = await api(`/api/runs/${id}/report`);
    setReport(data.report as Run);
  }, []);

  const generate = useCallback(async () => {
    await guarded(async () => {
      const data = (await api('/api/generate', {
        method: 'POST',
        body: JSON.stringify({ requirement }),
      })) as GenerateResult;
      setYaml(data.yaml);
      setMode(data.mode);
      setFeedback(data.feedback ?? []);
      setValidation(null);
      setSelectedCaseId('');
      setConfirmed(false);
      setNotice(
        data.mode === 'llm'
          ? `大模型已生成候选，经过${data.attempts}次生成/修正`
          : '当前为离线模板结果；配置模型API后可开展生成对照实验',
      );
    }, 'generate');
  }, [guarded, requirement]);

  const check = useCallback(async () => {
    await guarded(async () => {
      const data = await api('/api/cases/validate', {
        method: 'POST',
        body: JSON.stringify({ yaml }),
      });
      setValidation(data.validation as Validation);
      if (data.validation.valid) {
        setNotice('语法、结构和语义校验通过；仍需实际执行验证');
      }
    }, 'validate');
  }, [guarded, yaml]);

  const save = useCallback(async () => {
    await guarded(async () => {
      const data = await api('/api/cases', {
        method: 'POST',
        body: JSON.stringify({
          yaml,
          caseId: selectedCaseId || undefined,
          mode: mode || 'manual',
        }),
      });
      const freshCases = await load();
      // 必须用 load 返回的最新列表定位刚保存的用例：
      // 服务端会规范化 YAML，若不把编辑框同步为规范化结果，dirty 会误判为有未保存修改，
      // 导致“确认并执行”按钮永久禁用。
      selectCase(data.case.id, freshCases);
      setConfirmed(false);
      const checked = await api('/api/cases/validate', {
        method: 'POST',
        body: JSON.stringify({ yaml }),
      });
      setValidation(checked.validation as Validation);
      setNotice('用例已保存为不可变执行快照来源');
    }, 'save');
  }, [guarded, yaml, selectedCaseId, mode, load, selectCase]);

  const runCase = useCallback(async () => {
    await guarded(async () => {
      if (!activeCase || dirty) throw new Error('请先保存当前YAML，再确认执行');
      const authData = await api('/api/runs/authorize', {
        method: 'POST',
        body: JSON.stringify({ caseId: activeCase.id, caseHash: activeCase.hash }),
      });
      const data = await api('/api/runs', {
        method: 'POST',
        body: JSON.stringify({
          caseId: activeCase.id,
          caseHash: activeCase.hash,
          authorization: authData.authorization,
        }),
      });
      setConfirmed(true);
      setSelectedRunId(data.run.id);
      setNotice('执行已提交，正在采集步骤截图与断言结果');
      await load();
      await viewReport(data.run.id);
    }, 'run');
  }, [guarded, activeCase, dirty, load, viewReport]);

  const cancelRun = useCallback(
    async (id: string) => {
      await guarded(async () => {
        await api(`/api/runs/${id}/cancel`, { method: 'POST' });
        await load();
        if (report) await viewReport(report.id);
      });
    },
    [guarded, load, viewReport, report],
  );

  const refresh = useCallback(async () => {
    await guarded(async () => {
      await load();
    });
  }, [guarded, load]);

  // 首次加载 + 2.5 秒轮询；忙碌时跳过，避免打断进行中的请求。
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    void guarded(async () => {
      await load();
    });
    const timer = setInterval(() => {
      if (!busyRef.current) void load().catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [guarded, load]);

  return {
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
    confirmed,
    browserHint,
    dirty,
    activeCase,
    firstFailed,
    setRequirement,
    setYaml,
    setValidation,
    setConfirmed,
    load,
    guarded,
    generate,
    check,
    save,
    selectCase,
    runCase,
    viewReport,
    cancelRun,
    refresh,
  };
}

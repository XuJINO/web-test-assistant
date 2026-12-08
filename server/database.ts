import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { canonicalYaml, validateCase, type TestCase } from '../shared/case-schema.js';

export type RunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'cancelled';
export type StepResult = {
  index: number; action: string; description: string; status: 'passed' | 'failed' | 'skipped';
  startedAt: string; durationMs: number; actual?: string; expected?: string;
  screenshot?: string; error?: string;
};

export class Store {
  readonly db: DatabaseSync;
  constructor(path = process.env.DATABASE_PATH || './data/assistant.db', baseUrl = `http://127.0.0.1:${process.env.PORT || 3000}`) {
    const absolute = path === ':memory:' ? path : resolve(path);
    if (absolute !== ':memory:') mkdirSync(dirname(absolute), { recursive: true });
    this.db = new DatabaseSync(absolute);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, base_url TEXT NOT NULL,
        allowed_origins TEXT NOT NULL, settings TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS cases (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL,
        yaml TEXT NOT NULL, hash TEXT NOT NULL, requirement TEXT NOT NULL,
        generation_mode TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        FOREIGN KEY(project_id) REFERENCES projects(id)
      );
      CREATE TABLE IF NOT EXISTS authorizations (
        token TEXT PRIMARY KEY, case_id TEXT NOT NULL, case_hash TEXT NOT NULL,
        base_url TEXT NOT NULL, created_at TEXT NOT NULL,
        FOREIGN KEY(case_id) REFERENCES cases(id)
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY, case_id TEXT NOT NULL, case_hash TEXT NOT NULL,
        case_snapshot TEXT NOT NULL, base_url TEXT NOT NULL, status TEXT NOT NULL,
        created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT,
        error TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY(case_id) REFERENCES cases(id)
      );
      CREATE TABLE IF NOT EXISTS step_results (
        run_id TEXT NOT NULL, step_index INTEGER NOT NULL, result TEXT NOT NULL,
        PRIMARY KEY(run_id, step_index), FOREIGN KEY(run_id) REFERENCES runs(id)
      );
    `);
    this.db.prepare(`INSERT INTO projects VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET base_url=excluded.base_url, allowed_origins=excluded.allowed_origins, settings=excluded.settings`).run(
      'demo-hotel', '酒店预订演示系统', baseUrl,
      JSON.stringify([baseUrl, baseUrl.replace('127.0.0.1', 'localhost')]),
      JSON.stringify({ headless: true, defaultTimeoutMs: 10000 }),
    );
  }

  listProjects() {
    return (this.db.prepare('SELECT * FROM projects').all() as any[]).map(row => ({
      id: row.id, name: row.name, baseUrl: row.base_url,
      allowedOrigins: JSON.parse(row.allowed_origins), settings: JSON.parse(row.settings),
    }));
  }

  getProject(id: string) {
    return this.listProjects().find(project => project.id === id);
  }

  saveCase(yaml: string, mode = 'manual', id?: string) {
    const validation = validateCase(yaml);
    if (!validation.valid || !validation.case) {
      const error = new Error('用例校验失败') as Error & { details?: unknown };
      error.details = validation.errors;
      throw error;
    }
    const testCase = validation.case;
    const canonical = canonicalYaml(testCase);
    const hash = hashCase(canonical);
    const now = new Date().toISOString();
    const caseId = id || randomUUID();
    if (id) {
      const result = this.db.prepare(`UPDATE cases SET name=?, yaml=?, hash=?, requirement=?, generation_mode=?, updated_at=? WHERE id=?`)
        .run(testCase.name, canonical, hash, testCase.requirement, mode, now, caseId);
      if (!result.changes) throw new Error('用例不存在');
    } else {
      this.db.prepare(`INSERT INTO cases VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(caseId, testCase.projectId, testCase.name, canonical, hash, testCase.requirement, mode, now, now);
    }
    return this.getCase(caseId);
  }

  getCase(id: string) {
    const row = this.db.prepare('SELECT * FROM cases WHERE id=?').get(id) as any;
    if (!row) return null;
    return {
      id: row.id, projectId: row.project_id, name: row.name, yaml: row.yaml,
      hash: row.hash, requirement: row.requirement, generationMode: row.generation_mode,
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
  }

  listCases() {
    return (this.db.prepare('SELECT id FROM cases ORDER BY updated_at DESC').all() as { id: string }[])
      .map(row => this.getCase(row.id));
  }

  authorize(caseId: string, caseHash: string) {
    const testCase = this.getCase(caseId);
    if (!testCase) throw new Error('用例不存在');
    if (testCase.hash !== caseHash) throw new Error('用例已修改，请基于最新版本重新确认');
    const project = this.getProject(testCase.projectId);
    if (!project) throw new Error('项目不存在');
    const token = randomUUID();
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', process.env.AUTH_SECRET || 'local-development-only-change-me')
      .update(`${token}.${timestamp}.${caseHash}`).digest('hex');
    this.db.prepare('INSERT INTO authorizations VALUES (?, ?, ?, ?, ?)')
      .run(token, caseId, caseHash, project.baseUrl, new Date().toISOString());
    return { token, timestamp, signature, caseId, caseHash, baseUrl: project.baseUrl };
  }

  startRun(caseId: string, caseHash: string, auth: { token: string; timestamp: number; signature: string }) {
    const testCase = this.getCase(caseId);
    if (!testCase || testCase.hash !== caseHash) throw new Error('用例已变化，必须重新确认');
    const record = this.db.prepare('SELECT * FROM authorizations WHERE token=?').get(auth.token) as any;
    if (!record || record.case_id !== caseId || record.case_hash !== caseHash) throw new Error('执行授权无效');
    if (Math.abs(Math.floor(Date.now() / 1000) - auth.timestamp) > 600) throw new Error('执行授权已过期，请重新确认');
    const expected = createHmac('sha256', process.env.AUTH_SECRET || 'local-development-only-change-me')
      .update(`${auth.token}.${auth.timestamp}.${caseHash}`).digest('hex');
    if (auth.signature.length !== expected.length || !timingSafeEqual(Buffer.from(auth.signature), Buffer.from(expected))) {
      throw new Error('执行授权签名无效');
    }
    const id = randomUUID();
    this.db.prepare(`INSERT INTO runs (id,case_id,case_hash,case_snapshot,base_url,status,created_at)
      VALUES (?,?,?,?,?,?,?)`).run(id, caseId, caseHash, testCase.yaml, record.base_url, 'queued', new Date().toISOString());
    return this.getRun(id);
  }

  updateRun(id: string, values: { status?: RunStatus; startedAt?: string; finishedAt?: string; error?: string; cancelRequested?: boolean }) {
    const current = this.db.prepare('SELECT * FROM runs WHERE id=?').get(id) as any;
    if (!current) throw new Error('执行任务不存在');
    this.db.prepare(`UPDATE runs SET status=?, started_at=?, finished_at=?, error=?, cancel_requested=? WHERE id=?`)
      .run(values.status || current.status, values.startedAt ?? current.started_at,
        values.finishedAt ?? current.finished_at, values.error ?? current.error,
        values.cancelRequested === undefined ? current.cancel_requested : Number(values.cancelRequested), id);
  }

  getRun(id: string): any {
    const row = this.db.prepare('SELECT * FROM runs WHERE id=?').get(id) as any;
    if (!row) return null;
    const steps = (this.db.prepare('SELECT result FROM step_results WHERE run_id=? ORDER BY step_index').all(id) as any[])
      .map(item => JSON.parse(item.result) as StepResult);
    return {
      id: row.id, caseId: row.case_id, caseHash: row.case_hash, caseSnapshot: row.case_snapshot,
      baseUrl: row.base_url, status: row.status, createdAt: row.created_at,
      startedAt: row.started_at, finishedAt: row.finished_at, error: row.error,
      cancelRequested: Boolean(row.cancel_requested), steps,
    };
  }

  listRuns() {
    return (this.db.prepare('SELECT id FROM runs ORDER BY created_at DESC LIMIT 100').all() as { id: string }[])
      .map(row => {
        const run = this.getRun(row.id);
        const { caseSnapshot, steps, ...summary } = run;
        return { ...summary, stepCount: steps.length };
      });
  }

  saveStep(runId: string, index: number, result: StepResult) {
    this.db.prepare('INSERT OR REPLACE INTO step_results VALUES (?, ?, ?)')
      .run(runId, index, JSON.stringify(result));
  }

  clear() {
    this.db.exec('DELETE FROM step_results; DELETE FROM runs; DELETE FROM authorizations; DELETE FROM cases;');
  }

  close() { this.db.close(); }
}

export function hashCase(yamlOrCase: string | TestCase) {
  const canonical = typeof yamlOrCase === 'string' ? yamlOrCase : canonicalYaml(yamlOrCase);
  return createHash('sha256').update(canonical).digest('hex');
}

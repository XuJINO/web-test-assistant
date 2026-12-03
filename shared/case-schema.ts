import { z } from 'zod';
import { parse, stringify } from 'yaml';

export const ACTIONS = ['navigate', 'input', 'click', 'waitFor', 'assert', 'scroll', 'extract'] as const;

const stepBase = z.object({
  action: z.enum(ACTIONS),
  description: z.string().max(200).optional(),
}).strict();

export const stepSchema = z.discriminatedUnion('action', [
  stepBase.extend({ action: z.literal('navigate'), url: z.string().min(1).max(500) }),
  stepBase.extend({
    action: z.literal('input'), target: z.string().min(1).max(200),
    value: z.string().max(1000), selector: z.string().max(300).optional(),
  }),
  stepBase.extend({
    action: z.literal('click'), target: z.string().min(1).max(200),
    selector: z.string().max(300).optional(),
  }),
  stepBase.extend({
    action: z.literal('waitFor'), target: z.string().min(1).max(200),
    selector: z.string().max(300).optional(), timeoutMs: z.number().int().min(100).max(30000).default(10000),
  }),
  stepBase.extend({
    action: z.literal('assert'), condition: z.string().min(1).max(300),
    selector: z.string().max(300).optional(),
    expected: z.union([z.string(), z.number(), z.boolean()]).optional(),
  }),
  stepBase.extend({ action: z.literal('scroll'), target: z.string().max(200).optional() }),
  stepBase.extend({
    action: z.literal('extract'), target: z.string().min(1).max(200),
    selector: z.string().max(300).optional(), saveAs: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
  }),
]);

export const testCaseSchema = z.object({
  schemaVersion: z.literal('1.0'),
  name: z.string().min(1).max(100),
  projectId: z.literal('demo-hotel'),
  requirement: z.string().min(1).max(4000),
  preconditions: z.array(z.string().max(300)).max(10).default([]),
  steps: z.array(stepSchema).min(1).max(30),
}).strict();

export type TestStep = z.infer<typeof stepSchema>;
export type TestCase = z.infer<typeof testCaseSchema>;
export type ValidationError = { path: string; message: string; code: string };
export type ValidationResult = { valid: boolean; case?: TestCase; errors: ValidationError[] };

export function validateCase(source: string | unknown): ValidationResult {
  let raw: unknown;
  if (typeof source === 'string') {
    try { raw = parse(source); }
    catch (error) {
      return { valid: false, errors: [{ path: 'YAML', message: error instanceof Error ? error.message : 'YAML解析失败', code: 'YAML_SYNTAX' }] };
    }
  } else raw = source;
  const result = testCaseSchema.safeParse(raw);
  if (result.success) {
    const errors = semanticChecks(result.data);
    return errors.length ? { valid: false, errors } : { valid: true, case: result.data, errors: [] };
  }
  return {
    valid: false,
    errors: result.error.issues.map(issue => ({
      path: issue.path.join('.') || 'root', message: issue.message, code: issue.code,
    })),
  };
}

function semanticChecks(testCase: TestCase): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!testCase.steps.some(step => step.action === 'assert')) {
    errors.push({ path: 'steps', message: '每条用例至少需要一条assert结果验证', code: 'ASSERT_REQUIRED' });
  }
  const first = testCase.steps[0];
  if (first.action !== 'navigate') {
    errors.push({ path: 'steps.0.action', message: '第一步必须为navigate，明确被测页面', code: 'NAVIGATE_REQUIRED' });
  }
  const names = new Set<string>();
  testCase.steps.forEach((step, index) => {
    if (step.action === 'extract') {
      if (names.has(step.saveAs)) errors.push({ path: `steps.${index}.saveAs`, message: '提取变量名不能重复', code: 'DUPLICATE_VARIABLE' });
      names.add(step.saveAs);
    }
  });
  return errors;
}

export function canonicalYaml(testCase: TestCase): string {
  return stringify(testCase, { indent: 2, lineWidth: 100 });
}

export const caseJsonSchema = {
  type: 'object', additionalProperties: false,
  required: ['schemaVersion', 'name', 'projectId', 'requirement', 'preconditions', 'steps'],
  properties: {
    schemaVersion: { const: '1.0' },
    name: { type: 'string', minLength: 1, maxLength: 100 },
    projectId: { const: 'demo-hotel' },
    requirement: { type: 'string', minLength: 1, maxLength: 4000 },
    preconditions: { type: 'array', items: { type: 'string' }, maxItems: 10 },
    steps: {
      type: 'array', minItems: 1, maxItems: 30,
      items: {
        type: 'object', required: ['action'],
        properties: {
          action: { enum: ACTIONS }, description: { type: 'string' },
          url: { type: 'string' }, target: { type: 'string' }, selector: { type: 'string' },
          value: { type: 'string' }, timeoutMs: { type: 'integer', minimum: 100, maximum: 30000 },
          condition: { type: 'string' }, expected: { type: ['string', 'number', 'boolean'] },
          saveAs: { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]*$' },
        },
      },
    },
  },
} as const;

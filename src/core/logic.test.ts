import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BUDGET_POLICY,
  DEFAULT_EFFORT_CONFIGS,
  DEFAULT_PROVIDERS,
} from './constants';
import {
  calculateRemainingQuotaPct,
  detectDisagreement,
  enforceBudgetGuard,
  getQuotaVisualState,
  isProviderAvailable,
  redistributeUnfinishedTasks,
  resolveEffectiveEffort,
  selectAgentsForPipeline,
  validateCustomEndpointUrl,
} from './logic';
import type { CoreTask } from '../types/apiks';

test('getQuotaVisualState maps all 5 energy tiers accurately', () => {
  assert.equal(getQuotaVisualState(100), 'normal_yellow');
  assert.equal(getQuotaVisualState(51), 'normal_yellow');
  assert.equal(getQuotaVisualState(50), 'light_yellow');
  assert.equal(getQuotaVisualState(21), 'light_yellow');
  assert.equal(getQuotaVisualState(20), 'critical_red');
  assert.equal(getQuotaVisualState(11), 'critical_red');
  assert.equal(getQuotaVisualState(10), 'near_empty_dark');
  assert.equal(getQuotaVisualState(1), 'near_empty_dark');
  assert.equal(getQuotaVisualState(0), 'dead_offline');
  assert.equal(getQuotaVisualState(null), 'normal_yellow');
});

const CONNECTED_PROVIDERS = DEFAULT_PROVIDERS.map((p) =>
  p.id === 'oldai' ? p : { ...p, hasSecret: true }
);

test('0% quota, missing API key, or offline provider is excluded and marked unavailable', () => {
  const unconfiguredGemini = DEFAULT_PROVIDERS.find((p) => p.id === 'gemini')!;
  assert.equal(isProviderAvailable(unconfiguredGemini), false);

  const oldAi = DEFAULT_PROVIDERS.find((p) => p.id === 'oldai')!;
  assert.equal(isProviderAvailable(oldAi), false);

  const selection = selectAgentsForPipeline(
    CONNECTED_PROVIDERS,
    'web_work',
    'high',
    DEFAULT_EFFORT_CONFIGS,
    DEFAULT_BUDGET_POLICY,
    'Analyze multi-agent consensus systems'
  );
  assert.ok(selection.workers.length >= 4);
  assert.equal(
    selection.workers.some((w) => w.id === 'oldai'),
    false
  );
});

test('unknown quota does not fabricate limits', () => {
  const unknownProvider = {
    ...CONNECTED_PROVIDERS[0],
    quota: {
      ...CONNECTED_PROVIDERS[0].quota,
      quotaSource: 'unknown' as const,
      remainingPct: null,
    },
  };
  assert.equal(calculateRemainingQuotaPct(unknownProvider), null);
});

test('effort strategies adapt agent counts and AUTO scales by prompt complexity', () => {
  assert.equal(resolveEffectiveEffort('Hi', 'auto'), 'low');
  assert.equal(
    resolveEffectiveEffort(
      'Design a distributed multi-agent architecture with security audit and mathematical proof',
      'auto'
    ),
    'maximum'
  );

  const instantSelection = selectAgentsForPipeline(
    CONNECTED_PROVIDERS,
    'web_work',
    'instant',
    DEFAULT_EFFORT_CONFIGS,
    DEFAULT_BUDGET_POLICY,
    'Quick question'
  );
  assert.equal(instantSelection.workers.length, 1);
});

test('redistributeUnfinishedTasks moves failed or pending tasks off dead agents', () => {
  const tasks: CoreTask[] = [
    {
      taskId: 't1',
      title: 'Part A',
      assignedAgentId: 'groq',
      assignedRole: 'researcher',
      dependencies: [],
      expectedOutput: 'Research',
      status: 'running',
      budget: { maxTokens: 1000, maxCostUsd: 0.01, timeoutMs: 10000 },
    },
    {
      taskId: 't2',
      title: 'Part B',
      assignedAgentId: 'gemini',
      assignedRole: 'worker',
      dependencies: [],
      expectedOutput: 'Analysis',
      status: 'completed',
      budget: { maxTokens: 1000, maxCostUsd: 0.01, timeoutMs: 10000 },
    },
  ];

  const { tasks: updated, reassignedCount } = redistributeUnfinishedTasks(
    tasks,
    'groq',
    CONNECTED_PROVIDERS
  );
  assert.equal(reassignedCount, 1);
  assert.notEqual(updated[0].assignedAgentId, 'groq');
  assert.equal(updated[0].status, 'redistributed');
  assert.equal(updated[1].assignedAgentId, 'gemini');
  assert.equal(updated[1].status, 'completed');
});

test('detectDisagreement flags conflicts and avoids blind majority rule', () => {
  const report = detectDisagreement([
    { agentId: 'groq', agentName: 'Groq', stance: 'NO', confidence: 0.8, evidence: 'Branch A' },
    { agentId: 'gemini', agentName: 'Gemini', stance: 'YES', confidence: 0.9, evidence: 'Branch B' },
    { agentId: 'anthropic', agentName: 'Claude', stance: 'YES', confidence: 0.88, evidence: 'Branch B' },
  ]);
  assert.equal(report.hasDisagreement, true);
  assert.match(report.summary, /Groq concluded NO/);
  assert.match(report.summary, /rather than majority vote/);
});

test('enforceBudgetGuard halts execution before exceeding configured spend caps', () => {
  const overTask = enforceBudgetGuard(2.5, 0, 0, DEFAULT_BUDGET_POLICY);
  assert.equal(overTask.allowed, false);

  const overDaily = enforceBudgetGuard(0.5, 9.8, 10, DEFAULT_BUDGET_POLICY);
  assert.equal(overDaily.allowed, false);

  const within = enforceBudgetGuard(0.2, 1.0, 5.0, DEFAULT_BUDGET_POLICY);
  assert.equal(within.allowed, true);
});

test('validateCustomEndpointUrl blocks SSRF targets and allows valid HTTPS endpoints', () => {
  assert.equal(validateCustomEndpointUrl('http://127.0.0.1:8080/v1').valid, false);
  assert.equal(validateCustomEndpointUrl('http://localhost:3000/api').valid, false);
  assert.equal(validateCustomEndpointUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(validateCustomEndpointUrl('http://192.168.1.10/v1').valid, false);
  assert.equal(validateCustomEndpointUrl('file:///etc/passwd').valid, false);
  assert.equal(validateCustomEndpointUrl('https://api.openai.com/v1/chat/completions').valid, true);
});

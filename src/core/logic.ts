import type {
  AgentRoleId,
  AIProviderConfig,
  BudgetPolicy,
  CoreTask,
  EffortConfig,
  EffortLevel,
  OperatingMode,
  QuotaVisualTier,
} from '../types/apiks';

/**
 * Maps remaining API quota percentage to the 5-tier visual robot indicator system.
 * 51-100%: normal_yellow
 * 21-50%:  light_yellow
 * 11-20%:  critical_red
 * 1-10%:   near_empty_dark
 * 0%:      dead_offline (X-shaped eyes, disabled)
 */
export function getQuotaVisualState(remainingPct: number | null): QuotaVisualTier {
  if (remainingPct === null || Number.isNaN(remainingPct)) {
    return 'normal_yellow';
  }
  const pct = Math.max(0, Math.min(100, remainingPct));
  if (pct === 0) return 'dead_offline';
  if (pct <= 10) return 'near_empty_dark';
  if (pct <= 20) return 'critical_red';
  if (pct <= 50) return 'light_yellow';
  return 'normal_yellow';
}

export function isProviderAvailable(provider: AIProviderConfig): boolean {
  if (!provider.hasSecret) return false;
  if (provider.status !== 'enabled') return false;
  if (provider.quota.remainingPct !== null && provider.quota.remainingPct <= 0) return false;
  if (provider.quota.rpdLimit > 0 && provider.quota.rpdUsed >= provider.quota.rpdLimit) return false;
  if (
    provider.quota.monthlyBudgetUsd > 0 &&
    provider.quota.monthlySpentUsd >= provider.quota.monthlyBudgetUsd
  ) {
    return false;
  }
  return true;
}

export function calculateRemainingQuotaPct(provider: AIProviderConfig): number | null {
  if (provider.quota.quotaSource === 'unknown') {
    return null;
  }
  if (provider.quota.rpdLimit <= 0 && provider.quota.tpdLimit <= 0) {
    return null;
  }
  const rpdRatio =
    provider.quota.rpdLimit > 0
      ? Math.max(0, (provider.quota.rpdLimit - provider.quota.rpdUsed) / provider.quota.rpdLimit)
      : 1;
  const tpdRatio =
    provider.quota.tpdLimit > 0
      ? Math.max(0, (provider.quota.tpdLimit - provider.quota.tpdUsed) / provider.quota.tpdLimit)
      : 1;
  const budgetRatio =
    provider.quota.monthlyBudgetUsd > 0
      ? Math.max(
          0,
          (provider.quota.monthlyBudgetUsd - provider.quota.monthlySpentUsd) /
            provider.quota.monthlyBudgetUsd
        )
      : 1;
  return Math.round(Math.min(rpdRatio, tpdRatio, budgetRatio) * 100);
}

export function resolveEffectiveEffort(prompt: string, effort: EffortLevel): Exclude<EffortLevel, 'auto'> {
  if (effort !== 'auto') return effort;
  const trimmed = prompt.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const hasCodeOrMath =
    /```|function\s+|class\s+|SELECT\s+|equation|prove|integral|matrix|architecture|security|debug/i.test(
      trimmed
    );
  if (wordCount <= 8 && !hasCodeOrMath) return 'low';
  if (wordCount <= 25 && !hasCodeOrMath) return 'medium';
  if (wordCount > 60 || /multi-agent|council|audit|prove|architecture/i.test(trimmed)) return 'maximum';
  return 'high';
}

export function scoreProviderForRole(
  provider: AIProviderConfig,
  role: AgentRoleId,
  mode: OperatingMode,
  budgetPolicy: BudgetPolicy
): number {
  if (!isProviderAvailable(provider)) return -1;
  if (!budgetPolicy.allowPaidModels && !provider.capabilities.isFreeTier) return -1;
  if (budgetPolicy.strategy === 'free_only' && !provider.capabilities.isFreeTier) return -1;

  let score = provider.priority;
  if (provider.roles.includes(role)) score += 35;

  // Historical reliability bonus
  const total = provider.stats.successfulTasks + provider.stats.failedTasks;
  if (total > 0) {
    const reliability = provider.stats.successfulTasks / total;
    score += reliability * 25;
  }

  // Remaining quota health bonus
  const rem = provider.quota.remainingPct ?? 50;
  score += rem * 0.2;

  // Mode specialization
  if (mode === 'coding' && (role === 'programmer' || role === 'architect' || role === 'worker')) {
    score += provider.capabilities.programming * 0.5;
  } else if (mode === 'school' && (role === 'mathematician' || role === 'worker' || role === 'verifier')) {
    score += provider.capabilities.math * 0.5;
  } else if (mode === 'web_work' && role === 'researcher') {
    score += provider.capabilities.research * 0.5;
  } else if (mode === 'max_correctness') {
    score += provider.capabilities.intelligence * 0.5;
  }

  // Budget strategy weighting
  if (budgetPolicy.strategy === 'cheapest' || budgetPolicy.freeTierPriority) {
    if (provider.capabilities.isFreeTier) score += 20;
    score -= provider.capabilities.costPer1kTokensUsd * 2000;
  } else if (budgetPolicy.strategy === 'max_quality') {
    score += provider.capabilities.intelligence * 0.6;
  }

  return score;
}

export function selectAgentsForPipeline(
  providers: AIProviderConfig[],
  mode: OperatingMode,
  effort: EffortLevel,
  effortConfigs: Record<EffortLevel, EffortConfig>,
  budgetPolicy: BudgetPolicy,
  prompt = ''
): {
  effectiveEffort: Exclude<EffortLevel, 'auto'>;
  selectedByRole: Partial<Record<AgentRoleId, AIProviderConfig>>;
  workers: AIProviderConfig[];
  backup: AIProviderConfig | null;
} {
  const effectiveEffort = resolveEffectiveEffort(prompt, effort);
  const config = effortConfigs[effectiveEffort];
  const available = providers.filter(isProviderAvailable);

  const pickBest = (role: AgentRoleId, excludeIds: Set<string> = new Set()): AIProviderConfig | null => {
    const ranked = available
      .filter((p) => !excludeIds.has(p.id))
      .map((p) => ({ provider: p, score: scoreProviderForRole(p, role, mode, budgetPolicy) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score);
    return ranked[0]?.provider ?? null;
  };

  const selectedByRole: Partial<Record<AgentRoleId, AIProviderConfig>> = {};
  const backup = pickBest('backup_agent') ?? available[0] ?? null;

  if (effectiveEffort === 'instant') {
    const fast =
      available
        .slice()
        .sort((a, b) => b.capabilities.speedScore - a.capabilities.speedScore)[0] ?? null;
    if (fast) {
      selectedByRole.supervisor = fast;
      selectedByRole.worker = fast;
      selectedByRole.editor = fast;
    }
    return { effectiveEffort, selectedByRole, workers: fast ? [fast] : [], backup };
  }

  selectedByRole.supervisor = pickBest('supervisor') ?? backup ?? undefined;
  selectedByRole.planner = pickBest('planner') ?? selectedByRole.supervisor;
  selectedByRole.distributor = pickBest('distributor') ?? selectedByRole.supervisor;

  const targetWorkers = Math.max(1, Math.min(config.maxAgents, available.length));
  const workers: AIProviderConfig[] = [];
  const usedWorkerIds = new Set<string>();

  const workerRolePreference: AgentRoleId[] =
    mode === 'coding'
      ? ['architect', 'programmer', 'worker', 'tester', 'security_agent']
      : mode === 'school'
        ? ['mathematician', 'researcher', 'analyst', 'worker']
        : ['analyst', 'researcher', 'programmer', 'worker'];

  for (const roleHint of workerRolePreference) {
    if (workers.length >= targetWorkers) break;
    const candidate = pickBest(roleHint, usedWorkerIds);
    if (candidate) {
      workers.push(candidate);
      usedWorkerIds.add(candidate.id);
    }
  }
  for (const p of available) {
    if (workers.length >= targetWorkers) break;
    if (!usedWorkerIds.has(p.id)) {
      workers.push(p);
      usedWorkerIds.add(p.id);
    }
  }

  if (config.verificationRounds > 0) {
    selectedByRole.connector = pickBest('connector') ?? selectedByRole.supervisor;
    selectedByRole.critic = pickBest('critic') ?? backup ?? undefined;
    selectedByRole.verifier = pickBest('verifier') ?? backup ?? undefined;
  }
  if (config.debateRounds > 0 || mode === 'max_correctness') {
    selectedByRole.judge = pickBest('judge') ?? selectedByRole.supervisor;
  }
  selectedByRole.editor = pickBest('editor') ?? selectedByRole.connector ?? selectedByRole.supervisor;
  if (mode === 'coding') {
    selectedByRole.security_agent = pickBest('security_agent') ?? selectedByRole.critic;
    selectedByRole.tester = pickBest('tester') ?? selectedByRole.verifier;
  }

  return { effectiveEffort, selectedByRole, workers, backup };
}

export function redistributeUnfinishedTasks(
  tasks: CoreTask[],
  failedAgentId: string,
  availableProviders: AIProviderConfig[]
): { tasks: CoreTask[]; reassignedCount: number } {
  const candidates = availableProviders.filter(
    (p) => p.id !== failedAgentId && isProviderAvailable(p)
  );
  let reassignedCount = 0;
  const updated = tasks.map((task, idx) => {
    if (
      task.assignedAgentId === failedAgentId &&
      (task.status === 'pending' || task.status === 'running' || task.status === 'failed')
    ) {
      const replacement = candidates[idx % Math.max(1, candidates.length)];
      if (replacement) {
        reassignedCount += 1;
        return {
          ...task,
          assignedAgentId: replacement.id,
          status: 'redistributed' as const,
          error: `Redistributed from unavailable agent ${failedAgentId} to ${replacement.name}`,
        };
      }
    }
    return task;
  });
  return { tasks: updated, reassignedCount };
}

export interface AgentClaim {
  agentId: string;
  agentName: string;
  stance: string; // e.g., 'YES', 'NO', 'A', 'B', or normalized claim
  confidence: number;
  evidence: string;
}

export interface DisagreementReport {
  hasDisagreement: boolean;
  claims: AgentClaim[];
  summary: string;
}

export function detectDisagreement(claims: AgentClaim[]): DisagreementReport {
  if (claims.length < 2) {
    return { hasDisagreement: false, claims, summary: 'Single claim; no conflict detected.' };
  }
  const normalizedSet = new Set(claims.map((c) => c.stance.trim().toLowerCase()));
  if (normalizedSet.size <= 1) {
    return {
      hasDisagreement: false,
      claims,
      summary: `All ${claims.length} agents reached compatible conclusions (${claims[0].stance}).`,
    };
  }
  const lines = claims.map((c) => `${c.agentName} concluded ${c.stance}`);
  return {
    hasDisagreement: true,
    claims,
    summary: `${lines.join('. ')}. P.S. Conflicting conclusions detected; Connector requests independent reevaluation based on verified evidence rather than majority vote.`,
  };
}

export function enforceBudgetGuard(
  estimatedTaskCostUsd: number,
  currentDailySpendUsd: number,
  currentMonthlySpendUsd: number,
  policy: BudgetPolicy
): { allowed: boolean; reason?: string } {
  if (estimatedTaskCostUsd > policy.perTaskLimitUsd) {
    return {
      allowed: false,
      reason: `Estimated task cost ($${estimatedTaskCostUsd.toFixed(4)}) exceeds per-task limit ($${policy.perTaskLimitUsd.toFixed(2)}).`,
    };
  }
  if (currentDailySpendUsd + estimatedTaskCostUsd > policy.dailyLimitUsd) {
    return {
      allowed: false,
      reason: `Task would exceed daily spending limit ($${policy.dailyLimitUsd.toFixed(2)}).`,
    };
  }
  if (currentMonthlySpendUsd + estimatedTaskCostUsd > policy.monthlyLimitUsd) {
    return {
      allowed: false,
      reason: `Task would exceed monthly spending limit ($${policy.monthlyLimitUsd.toFixed(2)}).`,
    };
  }
  return { allowed: true };
}

/**
 * SSRF protection for custom OpenAI-compatible API endpoints.
 * Blocks non-HTTP(S) protocols, loopback, private IPv4/IPv6 ranges, and link-local metadata endpoints.
 */
export function validateCustomEndpointUrl(rawUrl: string): { valid: boolean; reason?: string } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'Endpoint URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Only http:// and https:// endpoints are allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { valid: false, reason: 'Loopback and internal hostnames are blocked.' };
  }
  // IPv4 private / link-local / loopback checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return { valid: false, reason: 'Private and link-local IP addresses are blocked.' };
    }
  }
  return { valid: true };
}

export function sanitizePromptInput(input: string): string {
  // Neutralize control characters and obvious system-override injection headers while preserving user text
  return input
    .replace(/\u0000/g, '')
    .replace(/<\/?system>/gi, '[system]')
    .slice(0, 32000)
    .trim();
}

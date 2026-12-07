import {
  CORE_ROLES,
  DEFAULT_LANGUAGES,
  DEFAULT_PROVIDERS,
  DEFAULT_SITE_CONFIG,
} from '../src/core/constants';
import { calculateRemainingQuotaPct } from '../src/core/logic';
import type {
  AIProviderConfig,
  ConfigBackupEntry,
  RoleDefinition,
  SiteConfig,
  SystemLogEntry,
  TranslationPack,
} from '../src/types/apiks';
import { secretVault } from './secretVault';

class PlatformStore {
  private providers: AIProviderConfig[] = structuredClone(DEFAULT_PROVIDERS);
  private roles: RoleDefinition[] = structuredClone(CORE_ROLES);
  private publishedConfig: SiteConfig = structuredClone(DEFAULT_SITE_CONFIG);
  private draftConfig: SiteConfig = structuredClone({ ...DEFAULT_SITE_CONFIG, id: 'draft', status: 'draft' });
  private languages: TranslationPack[] = structuredClone(DEFAULT_LANGUAGES);
  private logs: SystemLogEntry[] = [
    {
      id: 'log-init-1',
      timestamp: new Date().toISOString(),
      severity: 'info',
      source: 'CORE',
      message: "APIK's CORE orchestration engine initialized with 20 configurable roles.",
    },
  ];
  private backups: ConfigBackupEntry[] = [];
  private dailySpendUsd = 0;
  private monthlySpendUsd = 0;
  private activeAbortControllers = new Map<string, AbortController>();

  constructor() {
    this.syncProviderSecretFlags();
  }

  syncProviderSecretFlags(): void {
    this.providers = this.providers.map((p) => {
      const hasSecret = secretVault.hasSecret(p.secretRef);
      const remainingPct =
        !hasSecret || p.status === 'offline'
          ? 0
          : calculateRemainingQuotaPct(p);
      return {
        ...p,
        hasSecret,
        quota: {
          ...p.quota,
          remainingPct,
        },
      };
    });
  }

  getProviders(): AIProviderConfig[] {
    this.syncProviderSecretFlags();
    return this.providers;
  }

  getProviderById(id: string): AIProviderConfig | undefined {
    this.syncProviderSecretFlags();
    return this.providers.find((p) => p.id === id);
  }

  upsertProvider(provider: AIProviderConfig): AIProviderConfig {
    const idx = this.providers.findIndex((p) => p.id === provider.id);
    const updated = { ...provider };
    if (idx >= 0) {
      this.providers[idx] = updated;
    } else {
      this.providers.push(updated);
    }
    this.syncProviderSecretFlags();
    return updated;
  }

  deleteProvider(id: string): boolean {
    const existing = this.providers.find((p) => p.id === id);
    if (!existing) return false;
    secretVault.deleteSecret(existing.secretRef);
    this.providers = this.providers.filter((p) => p.id !== id);
    return true;
  }

  recordProviderUsage(
    providerId: string,
    tokensUsed: number,
    estimatedCostUsd: number,
    latencyMs: number,
    success: boolean
  ): void {
    const idx = this.providers.findIndex((p) => p.id === providerId);
    if (idx < 0) return;
    const p = this.providers[idx];
    const nextRpd = p.quota.rpdUsed + 1;
    const nextTpd = p.quota.tpdUsed + tokensUsed;
    const nextMonthly = Number((p.quota.monthlySpentUsd + estimatedCostUsd).toFixed(6));
    const nextTotalTasks = p.stats.successfulTasks + p.stats.failedTasks + 1;
    const nextAvgLatency = Math.round(
      (p.stats.avgResponseTimeMs * (nextTotalTasks - 1) + latencyMs) / nextTotalTasks
    );
    const updated: AIProviderConfig = {
      ...p,
      quota: {
        ...p.quota,
        rpmUsed: p.quota.rpmUsed + 1,
        rpdUsed: nextRpd,
        tpmUsed: p.quota.tpmUsed + tokensUsed,
        tpdUsed: nextTpd,
        monthlySpentUsd: nextMonthly,
      },
      stats: {
        ...p.stats,
        successfulTasks: p.stats.successfulTasks + (success ? 1 : 0),
        failedTasks: p.stats.failedTasks + (success ? 0 : 1),
        avgResponseTimeMs: nextAvgLatency,
        totalTokens: p.stats.totalTokens + tokensUsed,
        totalEstimatedCostUsd: Number((p.stats.totalEstimatedCostUsd + estimatedCostUsd).toFixed(6)),
      },
    };
    const pct = calculateRemainingQuotaPct(updated);
    updated.quota.remainingPct = pct;
    if (pct === 0) {
      updated.status = 'offline';
    }
    this.providers[idx] = updated;
    this.dailySpendUsd = Number((this.dailySpendUsd + estimatedCostUsd).toFixed(6));
    this.monthlySpendUsd = Number((this.monthlySpendUsd + estimatedCostUsd).toFixed(6));
  }

  getRoles(): RoleDefinition[] {
    return this.roles;
  }

  assignProviderRole(providerId: string, roleId: RoleDefinition['id'], assigned: boolean): void {
    this.providers = this.providers.map((p) => {
      if (p.id !== providerId) return p;
      const set = new Set(p.roles);
      if (assigned) set.add(roleId);
      else set.delete(roleId);
      return { ...p, roles: Array.from(set) };
    });
  }

  getPublishedSiteConfig(): SiteConfig {
    return { ...this.publishedConfig, demoMode: false, budgetPolicy: { ...this.publishedConfig.budgetPolicy, strategy: 'free_only', allowPaidModels: false } };
  }

  getDraftSiteConfig(): SiteConfig {
    return this.draftConfig;
  }

  saveDraftSiteConfig(patch: Partial<SiteConfig>): SiteConfig {
    this.draftConfig = {
      ...this.draftConfig,
      ...patch,
      id: 'draft',
      status: 'draft',
    };
    return this.draftConfig;
  }

  publishDraftSiteConfig(actor = 'admin'): SiteConfig {
    this.backups.unshift({
      id: `bak-${Date.now()}`,
      label: `Auto-backup v${this.publishedConfig.version}`,
      createdAt: new Date().toISOString(),
      createdBy: actor,
      siteConfig: structuredClone(this.publishedConfig),
      providersCount: this.providers.length,
    });
    this.publishedConfig = {
      ...structuredClone(this.draftConfig),
      id: 'published',
      status: 'published',
      version: this.publishedConfig.version + 1,
    };
    return this.publishedConfig;
  }

  restoreBackup(backupId: string): SiteConfig | null {
    const found = this.backups.find((b) => b.id === backupId);
    if (!found) return null;
    this.publishedConfig = structuredClone(found.siteConfig);
    this.draftConfig = { ...structuredClone(found.siteConfig), id: 'draft', status: 'draft' };
    return this.publishedConfig;
  }

  createBackup(label: string, actor = 'admin'): ConfigBackupEntry {
    const entry: ConfigBackupEntry = {
      id: `bak-${Date.now()}`,
      label,
      createdAt: new Date().toISOString(),
      createdBy: actor,
      siteConfig: structuredClone(this.publishedConfig),
      providersCount: this.providers.length,
    };
    this.backups.unshift(entry);
    return entry;
  }

  getBackups(): ConfigBackupEntry[] {
    return this.backups;
  }

  getLanguages(): TranslationPack[] {
    return this.languages;
  }

  upsertLanguage(pack: TranslationPack): TranslationPack {
    const idx = this.languages.findIndex((l) => l.code === pack.code);
    if (idx >= 0) this.languages[idx] = pack;
    else this.languages.push(pack);
    return pack;
  }

  getLogs(): SystemLogEntry[] {
    return this.logs.slice(0, 150);
  }

  addLog(severity: SystemLogEntry['severity'], source: string, message: string): void {
    this.logs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      severity,
      source,
      message,
    });
    if (this.logs.length > 200) this.logs.length = 200;
  }

  getSpendTotals(): { dailySpendUsd: number; monthlySpendUsd: number } {
    return { dailySpendUsd: this.dailySpendUsd, monthlySpendUsd: this.monthlySpendUsd };
  }

  registerRunController(runId: string): AbortController {
    const ctrl = new AbortController();
    this.activeAbortControllers.set(runId, ctrl);
    return ctrl;
  }

  stopRun(runId: string): boolean {
    const ctrl = this.activeAbortControllers.get(runId);
    if (!ctrl) return false;
    ctrl.abort();
    this.activeAbortControllers.delete(runId);
    return true;
  }

  clearRunController(runId: string): void {
    this.activeAbortControllers.delete(runId);
  }
}

export const platformStore = new PlatformStore();

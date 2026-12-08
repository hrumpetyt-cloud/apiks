export type ProviderProtocol =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'deepseek'
  | 'mistral'
  | 'openrouter'
  | 'xai'
  | 'cohere'
  | 'openai_compatible';

export type AgentRoleId =
  | 'supervisor'
  | 'distributor'
  | 'planner'
  | 'worker'
  | 'researcher'
  | 'analyst'
  | 'mathematician'
  | 'programmer'
  | 'architect'
  | 'critic'
  | 'verifier'
  | 'connector'
  | 'judge'
  | 'optimizer'
  | 'memory_manager'
  | 'security_agent'
  | 'translator'
  | 'tester'
  | 'editor'
  | 'backup_agent';

export type OperatingMode = 'web_work' | 'school' | 'max_correctness' | 'coding';

export type EffortLevel = 'instant' | 'low' | 'medium' | 'high' | 'maximum' | 'auto';

export type BudgetStrategy = 'free_only' | 'cheapest' | 'balanced' | 'max_quality' | 'custom';

export type RobotAnimationState =
  | 'idle'
  | 'thinking'
  | 'reading'
  | 'writing'
  | 'coding'
  | 'searching'
  | 'receiving_task'
  | 'sending_task'
  | 'communicating'
  | 'debating'
  | 'disagreeing'
  | 'checking_info'
  | 'detecting_error'
  | 'correcting_answer'
  | 'connecting_results'
  | 'waiting'
  | 'finishing'
  | 'losing_connection'
  | 'recovering'
  | 'out_of_quota';

export type QuotaVisualTier =
  | 'normal_yellow'   // 51-100%
  | 'light_yellow'    // 21-50%
  | 'critical_red'    // 11-20%
  | 'near_empty_dark' // 1-10%
  | 'dead_offline';   // 0%

export interface RoleDefinition {
  id: AgentRoleId;
  name: string;
  russianName?: string;
  description: string;
  defaultPriority: number;
}

export interface ModelCapabilities {
  intelligence: number; // 1-100
  math: number;
  programming: number;
  research: number;
  imageInput: boolean;
  fileInput: boolean;
  contextWindow: number;
  toolSupport: boolean;
  structuredOutput: boolean;
  speedScore: number; // 1-100
  costPer1kTokensUsd: number;
  isFreeTier: boolean;
}

export interface ProviderQuotaTracking {
  rpmUsed: number;
  rpmLimit: number;
  rpdUsed: number;
  rpdLimit: number;
  tpmUsed: number;
  tpmLimit: number;
  tpdUsed: number;
  tpdLimit: number;
  monthlySpentUsd: number;
  monthlyBudgetUsd: number;
  remainingPct: number | null; // null = UNKNOWN
  quotaSource: 'verified' | 'local' | 'unknown';
  resetTimeIso: string | null;
}

export interface ProviderPerformanceStats {
  successfulTasks: number;
  failedTasks: number;
  avgResponseTimeMs: number;
  verifiedCorrectCount: number;
  totalTokens: number;
  totalEstimatedCostUsd: number;
  totalActualCostUsd: number | null;
  disagreementCount: number;
}

export interface AIProviderConfig {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  modelId: string;
  endpoint: string;
  secretRef: string;
  hasSecret: boolean;
  roles: AgentRoleId[];
  priority: number;
  status: 'enabled' | 'disabled' | 'offline';
  fallbackProviderId?: string;
  customParams?: Record<string, unknown>;
  capabilities: ModelCapabilities;
  quota: ProviderQuotaTracking;
  stats: ProviderPerformanceStats;
  avatarAccent?: string;
}

export interface CoreTask {
  taskId: string;
  title: string;
  assignedAgentId: string;
  assignedRole: AgentRoleId;
  dependencies: string[];
  expectedOutput: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'redistributed';
  result?: string;
  evidence?: string[];
  budget: {
    maxTokens: number;
    maxCostUsd: number;
    timeoutMs: number;
  };
  error?: string;
}

export interface CouncilMessage {
  id: string;
  agentId: string;
  agentName: string;
  protocol: ProviderProtocol;
  role: AgentRoleId;
  round: number;
  timestamp: string;
  summary: string;
  stance?: string;
  evidence?: string;
  isDisagreement?: boolean;
  isCorrection?: boolean;
  isFinalDecision?: boolean;
  verified?: boolean;
  isDemo?: boolean;
}

export interface NetworkParticleEvent {
  id: string;
  fromId: string; // 'core' or providerId
  toId: string;   // 'core' or providerId
  label: string;
  kind: 'task' | 'result' | 'debate' | 'error' | 'verify';
  timestamp: number;
}

export interface ExecutionStageInfo {
  id: string;
  label: string;
  role: AgentRoleId;
  agentName?: string;
  status: 'pending' | 'active' | 'done' | 'skipped' | 'error';
  detail?: string;
  durationMs?: number;
}

export interface ProviderRunUsage {
  providerId: string;
  providerName: string;
  model: string;
  status: 'success' | 'error';
  tokens: number | null;
  tokenSource: 'reported' | 'estimated' | 'unknown';
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd: number | null;
  actualCostUsd: number | null;
  latencyMs: number;
  error?: string;
}

export interface ExecutionSummary {
  runId: string;
  isDemo: boolean;
  mode: OperatingMode;
  effort: EffortLevel;
  budgetStrategy: BudgetStrategy;
  stages: ExecutionStageInfo[];
  tasks: CoreTask[];
  totalTokens: number;
  reportedTokens?: number;
  estimatedTokens?: number;
  usage?: ProviderRunUsage[];
  successfulProviderIds?: string[];
  estimatedCostUsd: number;
  actualCostUsd: number | null;
  durationMs: number;
  disagreementsResolved: number;
  redistributedTasks: number;
  activeAgentCount: number;
  warnings: string[];
  codingFiles?: Record<string, string>;
}

export interface AgentRuntimeState {
  providerId: string;
  animation: RobotAnimationState;
  currentRole?: AgentRoleId;
  currentTask?: string;
  progress: number; // 0-100
  responseTimeMs: number;
  connected: boolean;
  retryAt?: number;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  previewUrl?: string;
  textContent?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  attachments?: ChatAttachment[];
  councilLog?: CouncilMessage[];
  executionSummary?: ExecutionSummary;
  branchId?: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  folder: string;
  projectId?: string;
  mode: OperatingMode;
  effort: EffortLevel;
  pinned: boolean;
  archived: boolean;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface WorkspaceProject {
  id: string;
  name: string;
  description: string;
  mode: OperatingMode;
  createdAt: string;
  updatedAt: string;
}

export interface EffortConfig {
  id: EffortLevel;
  label: string;
  description: string;
  minAgents: number;
  maxAgents: number;
  verificationRounds: number;
  debateRounds: number;
  tokenBudget: number;
  timeoutMs: number;
  maxSpendUsd: number;
  reasoningLevel: 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
}

export interface BudgetPolicy {
  strategy: BudgetStrategy;
  dailyLimitUsd: number;
  weeklyLimitUsd: number;
  monthlyLimitUsd: number;
  perTaskLimitUsd: number;
  perUserDailyLimitUsd: number;
  freeTierPriority: boolean;
  allowPaidModels: boolean;
  autoFallbackToCheaper: boolean;
}

export interface SiteConfig {
  id: string;
  status: 'draft' | 'published';
  version: number;
  siteName: string;
  siteSubtitle: string;
  demoMode: boolean;
  colors: {
    primaryYellow: string;
    lightYellow: string;
    mainBg: string;
    secondaryBg: string;
  };
  fontFamily: 'Plus Jakarta Sans' | 'DM Sans' | 'Manrope';
  animationsEnabled: boolean;
  reducedMotion: boolean;
  performanceMode: boolean;
  particleDensity: 'low' | 'medium' | 'high';
  footerText: string;
  navVisibility: {
    council: boolean;
    projects: boolean;
    tools: boolean;
    statistics: boolean;
  };
  schoolSettings: {
    gradeLevel: string;
    explanationStyle: 'short' | 'detailed';
  };
  effortConfigs: Record<EffortLevel, EffortConfig>;
  budgetPolicy: BudgetPolicy;
}

export interface TranslationPack {
  code: string;
  name: string;
  nativeName: string;
  rtl: boolean;
  entries: Record<string, string>;
}

export interface SystemLogEntry {
  id: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  source: string;
  message: string;
}

export interface ConfigBackupEntry {
  id: string;
  label: string;
  createdAt: string;
  createdBy: string;
  siteConfig: SiteConfig;
  providersCount: number;
}

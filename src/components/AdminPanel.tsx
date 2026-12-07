import { apiFetch } from '../firebase/api';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Coins,
  Cpu,
  Database,
  FileText,
  Globe,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  Lock,
  Network,
  Paintbrush,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Shield,
  Sliders,
  Trash2,
  Users,
  Wifi,
} from 'lucide-react';
import type {
  AIProviderConfig,
  AgentRoleId,
  ConfigBackupEntry,
  EffortLevel,
  ProviderProtocol,
  RoleDefinition,
  SiteConfig,
  SystemLogEntry,
  TranslationPack,
} from '../types/apiks';
import { ProviderLogo } from './ProviderLogo';
import { RobotAvatar } from './RobotAvatar';

type AdminSection =
  | 'overview'
  | 'providers'
  | 'api_keys'
  | 'models'
  | 'roles'
  | 'orchestration'
  | 'website_editor'
  | 'users'
  | 'chats'
  | 'languages'
  | 'statistics'
  | 'costs'
  | 'security'
  | 'logs'
  | 'backups'
  | 'settings';

interface AdminPanelProps {
  onRefreshBootstrap: () => Promise<void>;
  onCloseAdmin: () => void;
  totalLocalChats: number;
  userEmail?: string | null;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  onRefreshBootstrap,
  onCloseAdmin,
  totalLocalChats,
  userEmail,
}) => {
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [isConfigured, setIsConfigured] = useState<boolean>(true);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [section, setSection] = useState<AdminSection>('overview');

  const [providers, setProviders] = useState<AIProviderConfig[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [draftConfig, setDraftConfig] = useState<SiteConfig | null>(null);
  const [publishedConfig, setPublishedConfig] = useState<SiteConfig | null>(null);
  const [backups, setBackups] = useState<ConfigBackupEntry[]>([]);
  const [logs, setLogs] = useState<SystemLogEntry[]>([]);
  const [languages, setLanguages] = useState<TranslationPack[]>([]);
  const [spendTotals, setSpendTotals] = useState({ dailySpendUsd: 0, monthlySpendUsd: 0 });

  const [statusMessage, setStatusMessage] = useState('');
  const [draggedProviderId, setDraggedProviderId] = useState<string | null>(null);

  // Add Provider Form State
  const [newName, setNewName] = useState('');
  const [newProtocol, setNewProtocol] = useState<ProviderProtocol>('openai_compatible');
  const [newModelId, setNewModelId] = useState('');
  const [newEndpoint, setNewEndpoint] = useState('https://api.openai.com/v1/chat/completions');
  const [newApiKey, setNewApiKey] = useState('');
  const [newPriority, setNewPriority] = useState(90);
  const [newDailyLimit, setNewDailyLimit] = useState(1500);
  const [newRoles, setNewRoles] = useState<AgentRoleId[]>(['worker']);
  const [testResultMap, setTestResultMap] = useState<Record<string, { ok: boolean; message: string }>>({});

  // Language Add Form
  const [langCode, setLangCode] = useState('');
  const [langName, setLangName] = useState('');
  const [langRtl, setLangRtl] = useState(false);

  const authHeaders = (tokenOverride?: string): Record<string, string> => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${tokenOverride ?? adminToken ?? ''}`,
  });

  const loadAdminBundle = async (tokenOverride?: string) => {
    const res = await apiFetch('/api/admin/data', {
      headers: authHeaders(tokenOverride),
    });
    if (!res.ok) return;
    const data = await res.json();
    setProviders(data.providers);
    setRoles(data.roles);
    setDraftConfig(data.draftConfig);
    setPublishedConfig(data.publishedConfig);
    setBackups(data.backups);
    setLogs(data.logs);
    setLanguages(data.languages);
    setSpendTotals(data.spendTotals);
  };

  useEffect(() => {
    apiFetch('/api/admin/status')
      .then((r) => r.json())
      .then((d) => setIsConfigured(Boolean(d.configured)))
      .catch(() => {});
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const endpoint = isConfigured ? '/api/admin/login' : '/api/admin/claim';
    const res = await apiFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: passcodeInput }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || 'Authentication failed.');
      return;
    }
    setAdminToken(data.token);
    setIsConfigured(true);
    setPasscodeInput('');
    await loadAdminBundle(data.token);
  };

  const handleAddProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage('');
    const res = await apiFetch('/api/providers', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        name: newName,
        protocol: newProtocol,
        modelId: newModelId,
        endpoint: newEndpoint,
        apiKey: newApiKey,
        priority: newPriority,
        dailyRequestLimit: newDailyLimit,
        roles: newRoles,
        testConnection: Boolean(newApiKey.trim()),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMessage(data.error || 'Failed to add provider.');
      return;
    }
    setNewName('');
    setNewModelId('');
    setNewApiKey('');
    setStatusMessage(`Provider ${data.provider.name} added to APIK's CORE.`);
    await loadAdminBundle();
    await onRefreshBootstrap();
  };

  const handleTestProvider = async (id: string) => {
    setTestResultMap((prev) => ({ ...prev, [id]: { ok: true, message: 'Testing...' } }));
    const res = await apiFetch(`/api/providers/${id}/test`, {
      method: 'POST',
      headers: authHeaders(),
    });
    const data = await res.json();
    setTestResultMap((prev) => ({ ...prev, [id]: { ok: Boolean(data.ok), message: data.message } }));
    await loadAdminBundle();
  };

  const handlePatchProvider = async (id: string, patch: Record<string, unknown>) => {
    await apiFetch(`/api/providers/${id}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    await loadAdminBundle();
    await onRefreshBootstrap();
  };

  const handleDeleteProvider = async (id: string) => {
    await apiFetch(`/api/providers/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    await loadAdminBundle();
    await onRefreshBootstrap();
  };

  const handleAssignRole = async (providerId: string, roleId: AgentRoleId, assigned: boolean) => {
    await apiFetch('/api/roles/assign', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ providerId, roleId, assigned }),
    });
    await loadAdminBundle();
    await onRefreshBootstrap();
  };

  const handleSaveDraft = async (nextDraft: SiteConfig) => {
    setDraftConfig(nextDraft);
    await apiFetch('/api/site-config/draft', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(nextDraft),
    });
    setStatusMessage('Draft saved.');
  };

  const handlePublishDraft = async () => {
    const res = await apiFetch('/api/site-config/publish', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok) {
      setStatusMessage('Site configuration published live.');
      await loadAdminBundle();
      await onRefreshBootstrap();
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    const res = await apiFetch(`/api/site-config/restore/${backupId}`, {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok) {
      setStatusMessage('Restored configuration backup.');
      await loadAdminBundle();
      await onRefreshBootstrap();
    }
  };

  if (!adminToken) {
    return (
      <div className="max-w-md mx-auto my-12 rounded-2xl border border-[#FFD600]/40 bg-[#141414] p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[#FFD600]/15 text-[#FFD600]">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display font-bold text-lg text-white">
              {isConfigured ? "APIK's /admin Access" : 'Claim Initial Admin Passcode'}
            </h2>
            <p className="text-xs text-neutral-400">
              {isConfigured
                ? 'Verified server-side passcode required to manage providers, secrets, and CORE orchestration.'
                : 'No ADMIN_ACCESS_CODE environment secret detected. Set your initial admin passcode now (min 6 chars).'}
            </p>
          </div>
        </div>

        <form onSubmit={handleAuthSubmit} className="space-y-3">
          <div>
            <label htmlFor="admin-passcode" className="block text-xs text-neutral-300 mb-1">
              Administrator Passcode
            </label>
            <input
              id="admin-passcode"
              type="password"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="Enter passcode..."
              required
              minLength={6}
              className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#FFD600]"
            />
          </div>
          {authError && <p className="text-xs text-[#FF3030]">{authError}</p>}
          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={onCloseAdmin}
              className="px-4 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-neutral-300"
            >
              Back to Workspace
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#FFD600] text-black font-semibold text-sm hover:bg-[#FFF59D]"
            >
              {isConfigured ? 'Unlock Admin' : 'Claim & Unlock'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'providers', label: 'AI Providers', icon: <Bot className="w-4 h-4" /> },
    { id: 'api_keys', label: 'API Keys', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'models', label: 'Models', icon: <Cpu className="w-4 h-4" /> },
    { id: 'roles', label: 'AI Roles', icon: <Network className="w-4 h-4" /> },
    { id: 'orchestration', label: 'AI Orchestration', icon: <Sliders className="w-4 h-4" /> },
    { id: 'website_editor', label: 'Website Editor', icon: <Paintbrush className="w-4 h-4" /> },
    { id: 'users', label: 'Users', icon: <Users className="w-4 h-4" /> },
    { id: 'chats', label: 'Chats', icon: <FileText className="w-4 h-4" /> },
    { id: 'languages', label: 'Languages', icon: <Globe className="w-4 h-4" /> },
    { id: 'statistics', label: 'Statistics', icon: <Activity className="w-4 h-4" /> },
    { id: 'costs', label: 'Costs', icon: <Coins className="w-4 h-4" /> },
    { id: 'security', label: 'Security', icon: <Shield className="w-4 h-4" /> },
    { id: 'logs', label: 'Logs', icon: <Database className="w-4 h-4" /> },
    { id: 'backups', label: 'Backups', icon: <HardDrive className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-4">
      {/* Admin Sidebar */}
      <aside className="rounded-2xl border border-neutral-800 bg-[#141414] p-3 space-y-1 h-fit">
        <div className="px-2.5 py-2 mb-1 border-b border-neutral-800 flex items-center justify-between">
          <span className="font-display font-bold text-sm text-[#FFD600]">Admin Control</span>
          <button
            type="button"
            onClick={async () => {
              await apiFetch('/api/admin/logout', { method: 'POST', headers: authHeaders() });
              setAdminToken(null);
            }}
            className="text-[11px] text-neutral-400 hover:text-white"
          >
            Lock
          </button>
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
              section === item.id
                ? 'bg-[#FFD600] text-black font-semibold'
                : 'text-neutral-300 hover:bg-neutral-800/70'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </aside>

      {/* Main Admin Workspace */}
      <div className="space-y-4">
        {statusMessage && (
          <div className="rounded-xl border border-[#35D96B]/40 bg-[#0B1910] px-4 py-2.5 text-xs text-[#35D96B] flex items-center justify-between">
            <span>{statusMessage}</span>
            <button type="button" onClick={() => setStatusMessage('')} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {/* 1. OVERVIEW */}
        {section === 'overview' && draftConfig && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-lg text-white">
                  Platform Execution Mode
                </h2>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Switch between simulated Demo Mode (clearly labeled DEMO) and Live Mode using real configured API keys.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const updated = { ...draftConfig, demoMode: !draftConfig.demoMode };
                    await handleSaveDraft(updated);
                    await handlePublishDraft();
                  }}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                    draftConfig.demoMode
                      ? 'bg-[#FFD600] text-black'
                      : 'bg-[#35D96B] text-black'
                  }`}
                >
                  {draftConfig.demoMode ? 'DEMO MODE ACTIVE (Switch to Live)' : 'LIVE MODE ACTIVE (Switch to Demo)'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
                <div className="text-xs text-neutral-400">Registered Providers</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
                  {providers.length}
                </div>
              </div>
              <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
                <div className="text-xs text-neutral-400">CORE Roles</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-[#FFD600] mt-1">
                  {roles.length}
                </div>
              </div>
              <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
                <div className="text-xs text-neutral-400">Daily Spend</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-[#35D96B] mt-1">
                  ${spendTotals.dailySpendUsd.toFixed(4)}
                </div>
              </div>
              <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
                <div className="text-xs text-neutral-400">Config Version</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
                  v{publishedConfig?.version ?? 1}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. AI PROVIDERS */}
        {section === 'providers' && (
          <div className="space-y-4">
            <form
              onSubmit={handleAddProvider}
              className="rounded-2xl border border-[#FFD600]/30 bg-[#141414] p-5 space-y-4"
            >
              <h3 className="font-display font-bold text-base text-white flex items-center gap-2">
                <Plus className="w-5 h-5 text-[#FFD600]" />
                Add AI Provider (Instant CORE Registration)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-neutral-400 mb-1">Provider Name</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g., xAI Grok or Custom LLM"
                    className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Protocol Adapter</label>
                  <select
                    value={newProtocol}
                    onChange={(e) => setNewProtocol(e.target.value as ProviderProtocol)}
                    className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI / ChatGPT</option>
                    <option value="anthropic">Anthropic Claude</option>
                    <option value="groq">Groq</option>
                    <option value="deepseek">DeepSeek</option>
                    <option value="mistral">Mistral</option>
                    <option value="openrouter">OpenRouter</option>
                    <option value="xai">xAI</option>
                    <option value="cohere">Cohere</option>
                    <option value="openai_compatible">Custom OpenAI-Compatible</option>
                  </select>
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">Model ID</label>
                  <input
                    type="text"
                    required
                    value={newModelId}
                    onChange={(e) => setNewModelId(e.target.value)}
                    placeholder="e.g., grok-3 or gemini-4-hydrogen"
                    className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">API Endpoint (SSRF-Protected)</label>
                  <input
                    type="url"
                    value={newEndpoint}
                    onChange={(e) => setNewEndpoint(e.target.value)}
                    className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-neutral-400 mb-1">API Key (Stored Server-Side Only)</label>
                  <input
                    type="password"
                    value={newApiKey}
                    onChange={(e) => setNewApiKey(e.target.value)}
                    placeholder="Optional secret stored in server vault"
                    className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-neutral-400 mb-1">Priority</label>
                    <input
                      type="number"
                      value={newPriority}
                      onChange={(e) => setNewPriority(Number(e.target.value))}
                      className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-neutral-400 mb-1">Daily Limit</label>
                    <input
                      type="number"
                      value={newDailyLimit}
                      onChange={(e) => setNewDailyLimit(Number(e.target.value))}
                      className="w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 font-mono text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-neutral-400">Initial Roles:</span>
                {(['distributor', 'worker', 'researcher', 'critic', 'verifier', 'programmer', 'connector'] as AgentRoleId[]).map((r) => {
                  const active = newRoles.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        setNewRoles((prev) => (active ? prev.filter((x) => x !== r) : [...prev, r]))
                      }
                      className={`px-2.5 py-1 rounded border capitalize ${
                        active
                          ? 'bg-[#FFD600] text-black border-[#FFD600] font-semibold'
                          : 'bg-[#090909] text-neutral-300 border-neutral-800'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
                <button
                  type="submit"
                  className="ml-auto px-5 py-2 rounded-xl bg-[#FFD600] text-black font-semibold hover:bg-[#FFF59D]"
                >
                  Register Provider
                </button>
              </div>
            </form>

            {/* Provider List with Quota Simulator & Connection Tester */}
            <div className="space-y-2.5">
              {providers.map((p) => (
                <div
                  key={p.id}
                  className="rounded-2xl border border-neutral-800 bg-[#141414] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <RobotAvatar
                      remainingPct={p.quota.remainingPct}
                      animation={p.status === 'offline' ? 'out_of_quota' : 'idle'}
                      size={44}
                      label={p.name}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <ProviderLogo protocol={p.protocol} size={15} />
                        <span className="font-bold text-sm text-white">{p.name}</span>
                        <span className="font-mono text-neutral-400">{p.modelId}</span>
                        <span
                          className={`font-mono px-1.5 py-0.5 rounded ${
                            p.status === 'enabled'
                              ? 'bg-[#35D96B]/15 text-[#35D96B]'
                              : 'bg-[#FF3030]/15 text-[#FF3030]'
                          }`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <div className="text-neutral-400 font-mono truncate">
                        Secret: {p.secretRef} ({p.hasSecret ? 'Configured' : 'Unset'}) · Quota:{' '}
                        {p.quota.remainingPct ?? 'UNKNOWN'}%
                      </div>
                      {testResultMap[p.id] && (
                        <div className={testResultMap[p.id].ok ? 'text-[#35D96B]' : 'text-[#FF3030]'}>
                          {testResultMap[p.id].message}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-neutral-400">
                      <span>Quota %</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={p.quota.remainingPct ?? 50}
                        onChange={(e) =>
                          handlePatchProvider(p.id, { simulateRemainingPct: Number(e.target.value) })
                        }
                        className="w-24 accent-[#FFD600]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleTestProvider(p.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-700 text-neutral-200 hover:border-[#FFD600]"
                    >
                      <Wifi className="w-3.5 h-3.5" />
                      Test
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handlePatchProvider(p.id, {
                          status: p.status === 'enabled' ? 'disabled' : 'enabled',
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-700 text-neutral-200"
                    >
                      {p.status === 'enabled' ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProvider(p.id)}
                      aria-label={`Delete ${p.name}`}
                      className="p-1.5 rounded-lg text-neutral-500 hover:text-[#FF3030]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. API KEYS */}
        {section === 'api_keys' && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-white">
              Server-Side Secret Vault & Key Rotation
            </h3>
            <p className="text-xs text-neutral-400">
              Raw API keys are stored exclusively on the server (or Google Cloud Secret Manager) and never sent to browser clients.
            </p>
            <div className="space-y-2.5">
              {providers.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-neutral-800 bg-[#090909] p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-white">{p.name}</div>
                    <div className="font-mono text-neutral-400">
                      Ref: {p.secretRef} · Status: {p.hasSecret ? 'Secret present' : 'No secret configured'}
                    </div>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const input = e.currentTarget.elements.namedItem('rotateKey') as HTMLInputElement;
                      if (!input.value.trim()) return;
                      handlePatchProvider(p.id, { apiKey: input.value.trim() });
                      input.value = '';
                      setStatusMessage(`Rotated API key for ${p.name}.`);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      name="rotateKey"
                      type="password"
                      placeholder="New API key..."
                      className="rounded-lg bg-[#141414] border border-neutral-800 px-3 py-1.5 font-mono text-white"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-[#FFD600] text-black font-semibold"
                    >
                      Rotate Key
                    </button>
                  </form>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. MODELS */}
        {section === 'models' && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-white">
              Dynamic Model Registry & Endpoints
            </h3>
            <div className="space-y-2.5">
              {providers.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-neutral-800 bg-[#090909] p-3 grid grid-cols-1 md:grid-cols-[150px_1fr_1fr_100px] gap-2 items-center text-xs"
                >
                  <span className="font-semibold text-white">{p.name}</span>
                  <input
                    type="text"
                    defaultValue={p.modelId}
                    onBlur={(e) => {
                      if (e.target.value !== p.modelId) {
                        handlePatchProvider(p.id, { modelId: e.target.value });
                      }
                    }}
                    aria-label={`${p.name} model ID`}
                    className="rounded-lg bg-[#141414] border border-neutral-800 px-2.5 py-1.5 font-mono text-white"
                  />
                  <input
                    type="text"
                    defaultValue={p.endpoint}
                    onBlur={(e) => {
                      if (e.target.value !== p.endpoint) {
                        handlePatchProvider(p.id, { endpoint: e.target.value });
                      }
                    }}
                    aria-label={`${p.name} endpoint`}
                    className="rounded-lg bg-[#141414] border border-neutral-800 px-2.5 py-1.5 font-mono text-neutral-300"
                  />
                  <input
                    type="number"
                    defaultValue={p.priority}
                    onBlur={(e) => handlePatchProvider(p.id, { priority: Number(e.target.value) })}
                    aria-label={`${p.name} priority`}
                    className="rounded-lg bg-[#141414] border border-neutral-800 px-2.5 py-1.5 font-mono text-[#FFD600]"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 5. AI ROLES (DRAG-AND-DROP) */}
        {section === 'roles' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#FFD600]/30 bg-[#141414] p-4 space-y-3">
              <h3 className="font-display font-bold text-base text-white">
                Visual Drag-and-Drop Role Matrix (All 20 CORE Roles)
              </h3>
              <p className="text-xs text-neutral-400">
                Drag an AI model chip below and drop it onto any of the 20 roles, or click × to unassign.
              </p>
              <div className="flex flex-wrap gap-2">
                {providers.map((p) => (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={() => setDraggedProviderId(p.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090909] border border-[#FFD600]/40 text-xs font-semibold text-white cursor-grab active:cursor-grabbing"
                  >
                    <ProviderLogo protocol={p.protocol} size={14} />
                    <span>{p.name}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {roles.map((role) => {
                const assigned = providers.filter((p) => p.roles.includes(role.id));
                return (
                  <div
                    key={role.id}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedProviderId) {
                        handleAssignRole(draggedProviderId, role.id, true);
                        setDraggedProviderId(null);
                      }
                    }}
                    className="rounded-xl border border-neutral-800 bg-[#141414] p-3 space-y-2 hover:border-[#FFD600]/50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-display font-bold text-xs text-white">{role.name}</div>
                        {role.russianName && (
                          <div className="text-[10px] text-[#FFD600]">{role.russianName}</div>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-neutral-500">
                        P{role.defaultPriority}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-400 leading-snug">{role.description}</p>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {assigned.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleAssignRole(p.id, role.id, false)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#090909] border border-neutral-700 text-[11px] text-[#FFF59D] hover:border-[#FF3030]"
                          title="Click to unassign"
                        >
                          {p.name} ×
                        </button>
                      ))}
                      {assigned.length === 0 && (
                        <span className="text-[10px] text-neutral-500 italic">Drop AI here</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 6. AI ORCHESTRATION (EFFORT CONFIGS) */}
        {section === 'orchestration' && draftConfig && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-white">
                Effort Strategy & Debate Limits
              </h3>
              <button
                type="button"
                onClick={handlePublishDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFD600] text-black text-xs font-semibold"
              >
                <Save className="w-4 h-4" />
                Save & Publish
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {(Object.keys(draftConfig.effortConfigs) as EffortLevel[]).map((key) => {
                const cfg = draftConfig.effortConfigs[key];
                return (
                  <div key={key} className="rounded-xl border border-neutral-800 bg-[#090909] p-3.5 space-y-2">
                    <div className="font-display font-bold text-sm text-[#FFD600]">{cfg.label}</div>
                    <p className="text-neutral-400">{cfg.description}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-neutral-400">
                        Max Agents
                        <input
                          type="number"
                          value={cfg.maxAgents}
                          onChange={(e) => {
                            const next = {
                              ...draftConfig,
                              effortConfigs: {
                                ...draftConfig.effortConfigs,
                                [key]: { ...cfg, maxAgents: Number(e.target.value) },
                              },
                            };
                            handleSaveDraft(next);
                          }}
                          className="mt-1 w-full rounded bg-[#141414] border border-neutral-800 px-2 py-1 font-mono text-white"
                        />
                      </label>
                      <label className="text-neutral-400">
                        Debate Rounds
                        <input
                          type="number"
                          value={cfg.debateRounds}
                          onChange={(e) => {
                            const next = {
                              ...draftConfig,
                              effortConfigs: {
                                ...draftConfig.effortConfigs,
                                [key]: { ...cfg, debateRounds: Number(e.target.value) },
                              },
                            };
                            handleSaveDraft(next);
                          }}
                          className="mt-1 w-full rounded bg-[#141414] border border-neutral-800 px-2 py-1 font-mono text-white"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 7. WEBSITE EDITOR */}
        {section === 'website_editor' && draftConfig && (
          <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4">
            <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-bold text-base text-white">
                  Visual Website Editor (Draft / Publish / Restore)
                </h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveDraft(draftConfig)}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-700 text-white"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    onClick={handlePublishDraft}
                    className="px-4 py-1.5 rounded-lg bg-[#FFD600] text-black font-semibold"
                  >
                    Publish Live
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-neutral-300">
                  Website Name
                  <input
                    type="text"
                    value={draftConfig.siteName}
                    onChange={(e) => handleSaveDraft({ ...draftConfig, siteName: e.target.value })}
                    className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                  />
                </label>
                <label className="block text-neutral-300">
                  Tagline / Subtitle
                  <input
                    type="text"
                    value={draftConfig.siteSubtitle}
                    onChange={(e) => handleSaveDraft({ ...draftConfig, siteSubtitle: e.target.value })}
                    className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                  />
                </label>
                <label className="block text-neutral-300">
                  Primary Accent Color
                  <input
                    type="color"
                    value={draftConfig.colors.primaryYellow}
                    onChange={(e) =>
                      handleSaveDraft({
                        ...draftConfig,
                        colors: { ...draftConfig.colors, primaryYellow: e.target.value },
                      })
                    }
                    className="mt-1 block h-9 w-full rounded-lg bg-[#090909] border border-neutral-800 p-1"
                  />
                </label>
                <label className="block text-neutral-300">
                  Font Family
                  <select
                    value={draftConfig.fontFamily}
                    onChange={(e) =>
                      handleSaveDraft({
                        ...draftConfig,
                        fontFamily: e.target.value as SiteConfig['fontFamily'],
                      })
                    }
                    className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                  >
                    <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                    <option value="DM Sans">DM Sans</option>
                    <option value="Manrope">Manrope</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap gap-4 pt-2">
                <label className="inline-flex items-center gap-2 text-neutral-200">
                  <input
                    type="checkbox"
                    checked={draftConfig.animationsEnabled}
                    onChange={(e) =>
                      handleSaveDraft({ ...draftConfig, animationsEnabled: e.target.checked })
                    }
                    className="accent-[#FFD600]"
                  />
                  Background Particles & Network Motion
                </label>
                <label className="inline-flex items-center gap-2 text-neutral-200">
                  <input
                    type="checkbox"
                    checked={draftConfig.reducedMotion}
                    onChange={(e) =>
                      handleSaveDraft({ ...draftConfig, reducedMotion: e.target.checked })
                    }
                    className="accent-[#FFD600]"
                  />
                  Reduced-Motion Mode
                </label>
                <label className="inline-flex items-center gap-2 text-neutral-200">
                  <input
                    type="checkbox"
                    checked={draftConfig.performanceMode}
                    onChange={(e) =>
                      handleSaveDraft({ ...draftConfig, performanceMode: e.target.checked })
                    }
                    className="accent-[#FFD600]"
                  />
                  Performance Mode
                </label>
              </div>
            </div>

            {/* Live Preview Card */}
            <div className="rounded-2xl border border-neutral-800 bg-[#090909] p-4 space-y-3">
              <div className="text-xs font-mono text-neutral-400">Live Appearance Preview</div>
              <div
                className="rounded-xl border p-4 space-y-2"
                style={{
                  borderColor: draftConfig.colors.primaryYellow,
                  backgroundColor: draftConfig.colors.secondaryBg,
                }}
              >
                <div
                  className="font-bold text-lg"
                  style={{ color: draftConfig.colors.primaryYellow }}
                >
                  {draftConfig.siteName}
                </div>
                <div className="text-xs text-neutral-300">{draftConfig.siteSubtitle}</div>
                <div className="pt-2">
                  <span
                    className="inline-block px-3 py-1 rounded-lg text-xs font-bold text-black"
                    style={{ backgroundColor: draftConfig.colors.primaryYellow }}
                  >
                    Primary CTA Preview
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 8. USERS & 9. CHATS */}
        {(section === 'users' || section === 'chats') && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-3 text-xs">
            <h3 className="font-display font-bold text-base text-white">
              {section === 'users' ? 'Users & Role Access' : 'Conversations Overview'}
            </h3>
            <p className="text-neutral-400">
              {section === 'users'
                ? `Signed-in administrator account: ${userEmail || 'Local Preview Session'}. User PII is strictly isolated under /users/{uid}/private.`
                : `Active workspace conversations stored: ${totalLocalChats}. Conversations sync to Firebase Firestore when authenticated.`}
            </p>
          </div>
        )}

        {/* 10. LANGUAGES */}
        {section === 'languages' && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-4 text-xs">
            <h3 className="font-display font-bold text-base text-white">
              Multilingual Packs ({languages.length} configured)
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!langCode.trim() || !langName.trim()) return;
                await apiFetch('/api/languages', {
                  method: 'POST',
                  headers: authHeaders(),
                  body: JSON.stringify({
                    code: langCode.trim().toLowerCase(),
                    name: langName.trim(),
                    nativeName: langName.trim(),
                    rtl: langRtl,
                    entries: languages[0]?.entries ?? {},
                  }),
                });
                setLangCode('');
                setLangName('');
                await loadAdminBundle();
                await onRefreshBootstrap();
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={langCode}
                onChange={(e) => setLangCode(e.target.value)}
                placeholder="Code (e.g. nl)"
                className="w-28 rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
              />
              <input
                type="text"
                value={langName}
                onChange={(e) => setLangName(e.target.value)}
                placeholder="Language name"
                className="flex-1 rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
              />
              <label className="inline-flex items-center gap-1.5 text-neutral-300 px-2">
                <input
                  type="checkbox"
                  checked={langRtl}
                  onChange={(e) => setLangRtl(e.target.checked)}
                  className="accent-[#FFD600]"
                />
                RTL
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#FFD600] text-black font-semibold"
              >
                Add Language
              </button>
            </form>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {languages.map((l) => (
                <div key={l.code} className="rounded-xl bg-[#090909] border border-neutral-800 p-2.5">
                  <div className="font-semibold text-white">{l.nativeName}</div>
                  <div className="font-mono text-neutral-400">
                    {l.code} {l.rtl ? '· RTL' : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 11. STATISTICS & 12. COSTS */}
        {(section === 'statistics' || section === 'costs') && draftConfig && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-4 text-xs">
            <h3 className="font-display font-bold text-base text-white">
              Cost Management & Spending Guardrails
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-neutral-300">
                Routing Cost Strategy
                <select
                  value={draftConfig.budgetPolicy.strategy}
                  onChange={(e) =>
                    handleSaveDraft({
                      ...draftConfig,
                      budgetPolicy: {
                        ...draftConfig.budgetPolicy,
                        strategy: e.target.value as SiteConfig['budgetPolicy']['strategy'],
                      },
                    })
                  }
                  className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                >
                  <option value="free_only">Free Providers Only</option>
                  <option value="cheapest">Cheapest Available</option>
                  <option value="balanced">Balanced Performance</option>
                  <option value="max_quality">Maximum Quality</option>
                  <option value="custom">Custom Selection</option>
                </select>
              </label>
              <label className="text-neutral-300">
                Daily Spend Limit (USD)
                <input
                  type="number"
                  step="0.5"
                  value={draftConfig.budgetPolicy.dailyLimitUsd}
                  onChange={(e) =>
                    handleSaveDraft({
                      ...draftConfig,
                      budgetPolicy: {
                        ...draftConfig.budgetPolicy,
                        dailyLimitUsd: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 font-mono text-white"
                />
              </label>
              <label className="text-neutral-300">
                Monthly Spend Limit (USD)
                <input
                  type="number"
                  step="1"
                  value={draftConfig.budgetPolicy.monthlyLimitUsd}
                  onChange={(e) =>
                    handleSaveDraft({
                      ...draftConfig,
                      budgetPolicy: {
                        ...draftConfig.budgetPolicy,
                        monthlyLimitUsd: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 font-mono text-white"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={handlePublishDraft}
              className="px-4 py-2 rounded-xl bg-[#FFD600] text-black font-semibold"
            >
              Publish Budget Policy
            </button>
          </div>
        )}

        {/* 13. SECURITY */}
        {section === 'security' && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-2.5 text-xs text-neutral-300">
            <h3 className="font-display font-bold text-base text-white">
              Security & Firebase Posture
            </h3>
            <div className="flex items-center gap-2 text-[#35D96B]">
              <CheckCircle2 className="w-4 h-4" />
              <span>Firestore rules enforce email verification, schema validation, and PII isolation.</span>
            </div>
            <div className="flex items-center gap-2 text-[#35D96B]">
              <CheckCircle2 className="w-4 h-4" />
              <span>Custom provider endpoints pass SSRF private/loopback/metadata validation.</span>
            </div>
            <div className="flex items-center gap-2 text-[#35D96B]">
              <CheckCircle2 className="w-4 h-4" />
              <span>All AI API keys remain on the server; admin session tokens stay in memory only.</span>
            </div>
          </div>
        )}

        {/* 14. LOGS */}
        {section === 'logs' && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-white">System & Error Logs</h3>
              <button
                type="button"
                onClick={() => loadAdminBundle()}
                className="inline-flex items-center gap-1 text-neutral-400 hover:text-white"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>
            <div className="space-y-1.5 max-h-80 overflow-y-auto font-mono">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="rounded-lg bg-[#090909] border border-neutral-800 px-3 py-2 flex items-start gap-2"
                >
                  <span
                    className={
                      l.severity === 'error' || l.severity === 'critical'
                        ? 'text-[#FF3030]'
                        : l.severity === 'warning'
                          ? 'text-[#FFD600]'
                          : 'text-[#35D96B]'
                    }
                  >
                    [{l.severity.toUpperCase()}]
                  </span>
                  <span className="text-neutral-500">{l.source}:</span>
                  <span className="text-neutral-200 flex-1">{l.message}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 15. BACKUPS */}
        {section === 'backups' && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-white">
                Configuration Snapshots & Backups
              </h3>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch('/api/site-config/backup', {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({ label: `Manual Snapshot ${new Date().toLocaleTimeString()}` }),
                  });
                  await loadAdminBundle();
                }}
                className="px-3 py-1.5 rounded-lg bg-[#FFD600] text-black font-semibold"
              >
                Create Backup
              </button>
            </div>
            {backups.length === 0 ? (
              <p className="text-neutral-400">No backups recorded yet. Publishing or creating a backup adds a restore point here.</p>
            ) : (
              <div className="space-y-2">
                {backups.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-xl bg-[#090909] border border-neutral-800 p-3 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-white">{b.label}</div>
                      <div className="font-mono text-neutral-400">
                        {new Date(b.createdAt).toLocaleString()} · {b.providersCount} providers
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreBackup(b.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-700 text-[#FFD600]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 16. SETTINGS */}
        {section === 'settings' && draftConfig && (
          <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5 space-y-3 text-xs">
            <h3 className="font-display font-bold text-base text-white">School & Global Settings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-neutral-300">
                Default School Grade Level
                <input
                  type="text"
                  value={draftConfig.schoolSettings.gradeLevel}
                  onChange={(e) =>
                    handleSaveDraft({
                      ...draftConfig,
                      schoolSettings: { ...draftConfig.schoolSettings, gradeLevel: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                />
              </label>
              <label className="text-neutral-300">
                School Explanation Style
                <select
                  value={draftConfig.schoolSettings.explanationStyle}
                  onChange={(e) =>
                    handleSaveDraft({
                      ...draftConfig,
                      schoolSettings: {
                        ...draftConfig.schoolSettings,
                        explanationStyle: e.target.value as 'short' | 'detailed',
                      },
                    })
                  }
                  className="mt-1 w-full rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-white"
                >
                  <option value="detailed">Detailed Step-by-Step</option>
                  <option value="short">Short Answer</option>
                </select>
              </label>
            </div>
            <button
              type="button"
              onClick={handlePublishDraft}
              className="px-4 py-2 rounded-xl bg-[#FFD600] text-black font-semibold"
            >
              Publish Settings
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

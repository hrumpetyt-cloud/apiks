import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  Layers,
  Pause,
  Play,
  Plus,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { isProviderAvailable } from '../core/logic';
import { CORE_ROLES } from '../core/constants';
import {
  type DriveUploadResult,
  uploadZipToGoogleDrive,
} from '../firebase/client';
import type {
  AIProviderConfig,
  AgentRoleId,
  AgentRuntimeState,
  CouncilMessage,
  OperatingMode,
  WorkspaceProject,
} from '../types/apiks';
import { CodingWorkspace } from './CodingWorkspace';
import { ProviderLogo } from './ProviderLogo';
import { RobotAvatar } from './RobotAvatar';

export const AgentInspectorModal: React.FC<{
  provider: AIProviderConfig | null;
  onClose: () => void;
  runtime?: AgentRuntimeState;
  canEdit: boolean;
  onSaveRoles: (id: string, roles: AgentRoleId[]) => void;
}> = ({ provider, onClose, runtime, canEdit, onSaveRoles }) => {
  const [draft, setDraft] = useState<AgentRoleId[]>([]);
  React.useEffect(() => { setDraft(provider?.roles || []); }, [provider?.id, provider?.roles.join(',')]);
  if (!provider) return null;
  const failed = runtime?.animation === 'losing_connection';
  const readyToRetry=runtime?.animation==='idle'&&!runtime.connected;
  const available = isProviderAvailable(provider) && !failed;
  const missingKey = !provider.hasSecret;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${provider.name} Inspector`}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="max-w-2xl w-full max-h-[90vh] overflow-y-auto rounded-[24px] apple-glass-gold p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <RobotAvatar
              remainingPct={provider.quota.remainingPct}
              animation={runtime?.animation || (available ? 'idle' : 'out_of_quota')}
              size={58}
              label={provider.name}
              hasError={!available}
            />
            <div>
              <div className="flex items-center gap-2">
                <ProviderLogo protocol={provider.protocol} size={18} />
                <h3 className="font-display font-bold text-lg text-white">{provider.name}</h3>
                <span
                  className={`text-xs font-mono px-2.5 py-0.5 rounded-full ${
                    available
                      ? 'bg-[#35D96B]/15 text-[#35D96B]'
                      : 'bg-[#FF3030]/15 text-[#FF453A]'
                  }`}
                >
                  {runtime?.retryAt?'COOLDOWN':failed?'REQUEST FAILED':readyToRetry?'READY TO RETRY':available?provider.stats.successfulTasks>0?'RESPONSE RECEIVED':'KEY CONFIGURED':missingKey?'NO API KEY':'OFFLINE'}
                </span>
              </div>
              <p className="text-xs font-mono text-neutral-400 mt-0.5">
                Model: {provider.modelId} · Protocol: {provider.protocol}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {failed && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-xs text-red-300">{runtime?.currentTask || 'Provider request failed.'}{runtime?.retryAt ? ' · Retry after '+new Date(runtime.retryAt).toLocaleTimeString() : ''}</div>}
        {missingKey && (
          <div className="rounded-xl border border-[#FF453A]/40 bg-[#FF453A]/10 p-3 text-xs text-[#FF8A8A]">
            API key is not connected for <strong>{provider.name}</strong> ({provider.secretRef}). Configure it in server environment variables or <strong>/admin</strong> to activate this agent.
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">RPM</div>
            <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
              {provider.quota.rpmLimit > 0
                ? `${provider.quota.rpmUsed} / ${provider.quota.rpmLimit}`
                : `${provider.quota.rpmUsed} (limit unknown)`}
            </div>
          </div>
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">RPD</div>
            <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
              {provider.quota.rpdLimit > 0
                ? `${provider.quota.rpdUsed} / ${provider.quota.rpdLimit}`
                : `${provider.quota.rpdUsed} reqs`}
            </div>
          </div>
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">Tracked tokens today</div>
            <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
              {provider.quota.tpdLimit > 0
                ? `${provider.quota.tpdUsed.toLocaleString()} / ${provider.quota.tpdLimit.toLocaleString()}`
                : `${provider.quota.tpdUsed.toLocaleString()} tok`}
            </div>
          </div>
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">Monthly estimate</div>
            <div className="font-mono tabular-nums text-[#FFD600] font-semibold mt-0.5">
              ${provider.quota.monthlySpentUsd.toFixed(2)}
              {provider.quota.monthlyBudgetUsd > 0 ? ` / $${provider.quota.monthlyBudgetUsd.toFixed(2)}` : ''}
            </div>
          </div>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2"><span className="text-neutral-300 font-semibold">Assigned CORE Roles</span><span className="text-neutral-500">Select multiple</span></div>
          <div className="flex flex-wrap gap-2">
            {CORE_ROLES.map(role => <button key={role.id} type="button" disabled={!canEdit} title={role.description} aria-pressed={draft.includes(role.id)}
              onClick={() => setDraft(prev => prev.includes(role.id) ? prev.filter(r => r !== role.id) : [...prev, role.id])}
              className={'px-2.5 py-1.5 rounded-lg border text-xs transition-colors disabled:opacity-60 ' + (draft.includes(role.id) ? 'bg-[#FFD600] text-black border-[#FFD600]' : 'bg-black/50 border-neutral-700 text-neutral-300 hover:border-[#FFD600]')}>{role.name}</button>)}
          </div>
          <div className="flex items-center justify-between flex-wrap gap-2 pt-2">
            <span className="text-neutral-500">{canEdit ? 'Saved for this account on this browser; applied to each request.' : 'Sign in and finish the active run to edit roles.'}</span>
            <button type="button" disabled={!canEdit} onClick={() => onSaveRoles(provider.id,draft)} className="px-3 py-2 rounded-lg bg-[#FFD600] text-black font-semibold disabled:opacity-40">Save roles</button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">Success / Fail</div>
            <div className="font-mono tabular-nums text-[#35D96B] mt-0.5">
              {provider.stats.successfulTasks} / <span className="text-[#FF453A]">{provider.stats.failedTasks}</span>
            </div>
          </div>
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">Avg Latency</div>
            <div className="font-mono tabular-nums text-white mt-0.5">
              {provider.stats.avgResponseTimeMs > 0 ? `${provider.stats.avgResponseTimeMs} ms` : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">Quota Source</div>
            <div className="font-mono uppercase text-neutral-200 mt-0.5">
              {provider.quota.quotaSource}
            </div>
          </div>
          <div className="rounded-xl bg-black/50 border border-white/[0.08] p-2.5">
            <div className="text-neutral-400">Secret Reference</div>
            <div className="font-mono text-neutral-300 truncate mt-0.5">
              {provider.secretRef}
            </div>
          </div>
        </div>

        {!available && provider.quota.resetTimeIso && (
          <div className="rounded-xl border border-[#FF3030]/40 bg-[#1B0C0C] p-3 text-xs text-[#FF3030]">
            Expected quota recovery: {new Date(provider.quota.resetTimeIso).toLocaleString()}
          </div>
        )}
      </div>
    </div>
  );
};

export const CouncilTheaterView: React.FC<{
  councilLog: CouncilMessage[];
  providers: AIProviderConfig[];
  isRunning: boolean;
  isPaused: boolean;
  onTogglePause: () => void;
  onStop: () => void;
  onLaunchCouncilPrompt: (prompt: string) => void;
}> = ({
  councilLog,
  providers,
  isRunning,
  isPaused,
  onTogglePause,
  onStop,
  onLaunchCouncilPrompt,
}) => {
  const [topic, setTopic] = useState('');

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#FFD600]/30 bg-[#141414] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-[#FFD600]" />
            AI Council — Collective Deliberation Theater
          </h2>
          <p className="text-xs text-neutral-400 mt-1">
            Agents distribute subtasks, challenge contradictions, verify evidence, and resolve disagreements without blind majority vote.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isRunning && (
            <>
              <button
                type="button"
                onClick={onTogglePause}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-neutral-900 border border-neutral-700 text-xs font-semibold text-white hover:border-[#FFD600]"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={onStop}
                className="px-3 py-2 rounded-lg bg-[#FF3030] text-white text-xs font-semibold"
              >
                Stop Council
              </button>
            </>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!topic.trim()) return;
          onLaunchCouncilPrompt(topic.trim());
          setTopic('');
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Pose a complex problem or debate topic for the AI Council..."
          className="flex-1 rounded-xl bg-[#141414] border border-neutral-800 px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#FFD600]"
        />
        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-[#FFD600] text-black font-semibold text-sm hover:bg-[#FFF59D] whitespace-nowrap"
        >
          Convene Council
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-4">
        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4 space-y-3 min-h-[360px]">
          {councilLog.length === 0 ? (
            <div className="text-center py-12 text-xs text-neutral-400">
              Convene the AI Council above or run a prompt from Chat to observe structured multi-round agent deliberations.
            </div>
          ) : (
            councilLog.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                  m.isDisagreement
                    ? 'border-[#FF3030]/40 bg-[#1B0C0C]'
                    : m.isFinalDecision
                      ? 'border-[#35D96B]/40 bg-[#0B1910]'
                      : 'border-neutral-800 bg-[#090909]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ProviderLogo protocol={m.protocol} size={15} />
                    <span className="font-semibold text-white">{m.agentName}</span>
                    <span className="text-neutral-400 capitalize">({m.role.replace('_', ' ')})</span>
                    <span className="font-mono text-[#FFD600]">Round {m.round}</span>
                  </div>
                  <span className="font-mono tabular-nums text-neutral-500">{m.timestamp}</span>
                </div>
                <p className="text-neutral-200 leading-relaxed">{m.summary}</p>
              </div>
            ))
          )}
        </div>

        <aside className="rounded-2xl border border-neutral-800 bg-[#141414] p-4 space-y-3">
          <h3 className="font-display font-semibold text-sm text-white">Council Members</h3>
          <div className="space-y-2">
            {providers.map((p) => {
              const avail = isProviderAvailable(p);
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#090909] border border-neutral-800 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <RobotAvatar
                      remainingPct={p.quota.remainingPct}
                      animation={avail ? 'idle' : 'out_of_quota'}
                      size={30}
                      label={p.name}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{p.name}</div>
                      <div className="text-[10px] text-neutral-400 truncate">
                        {p.roles.slice(0, 2).join(', ')}
                      </div>
                    </div>
                  </div>
                  <span className={avail ? 'text-[#35D96B] font-mono' : 'text-[#FF3030] font-mono'}>
                    {p.quota.remainingPct ?? '??'}%
                  </span>
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
};

export const ProjectsView: React.FC<{
  projects: WorkspaceProject[];
  onCreateProject: (name: string, description: string, mode: OperatingMode) => void;
  onDeleteProject: (id: string) => void;
  onSelectProject: (id: string) => void;
}> = ({ projects, onCreateProject, onDeleteProject, onSelectProject }) => {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [mode, setMode] = useState<OperatingMode>('web_work');

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-5">
        <h2 className="font-display font-bold text-lg text-white flex items-center gap-2 mb-4">
          <FolderPlus className="w-5 h-5 text-[#FFD600]" />
          Projects Workspace
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onCreateProject(name.trim(), desc.trim(), mode);
            setName('');
            setDesc('');
          }}
          className="grid grid-cols-1 md:grid-cols-[1fr_1.5fr_180px_auto] gap-3"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name..."
            className="rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#FFD600]"
          />
          <input
            type="text"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Objective or context..."
            className="rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#FFD600]"
          />
          <select
            aria-label="Project operating mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as OperatingMode)}
            className="rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-sm text-white"
          >
            <option value="web_work">Web & Work</option>
            <option value="school">School</option>
            <option value="max_correctness">Maximum Correctness</option>
            <option value="coding">Coding</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFD600] text-black font-semibold text-sm hover:bg-[#FFF59D]"
          >
            <Plus className="w-4 h-4" />
            Create
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {projects.map((proj) => (
          <div
            key={proj.id}
            className="rounded-2xl border border-neutral-800 bg-[#141414] p-4 flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-semibold text-base text-white truncate">
                  {proj.name}
                </h3>
                <span className="text-[11px] font-mono text-[#FFD600] uppercase">
                  {proj.mode.replace('_', ' ')}
                </span>
              </div>
              <p className="text-xs text-neutral-400 mt-1.5">
                {proj.description || 'No description provided.'}
              </p>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-800/80">
              <button
                type="button"
                onClick={() => onSelectProject(proj.id)}
                className="text-xs font-semibold text-[#FFD600] hover:underline"
              >
                Open in Chat
              </button>
              <button
                type="button"
                onClick={() => onDeleteProject(proj.id)}
                aria-label={`Delete ${proj.name}`}
                className="p-1.5 rounded text-neutral-500 hover:text-[#FF3030]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const ToolsView: React.FC<{
  codingFiles?: Record<string, string>;
  onNotify?: (msg: string) => void;
}> = ({ codingFiles, onNotify }) => {
  const [mathExpr, setMathExpr] = useState('(125 * 4) / 25 + 18');
  const [mathOutput, setMathOutput] = useState<string>('38');
  const [driveUploading, setDriveUploading] = useState<'dist' | 'project' | null>(null);
  const [driveResult, setDriveResult] = useState<DriveUploadResult | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleSaveToDrive = async (target: 'dist' | 'project') => {
    setDriveUploading(target);
    setDriveError(null);
    setCopiedLink(false);
    try {
      const endpoint =
        target === 'dist' ? '/api/export-netlify-dist.zip' : '/api/export-project.zip';
      const fileName =
        target === 'dist' ? 'apiks-netlify-drop-dist.zip' : 'apiks-platform-netlify.zip';
      const uploaded = await uploadZipToGoogleDrive(endpoint, fileName);
      setDriveResult(uploaded);
      onNotify?.(`Uploaded ${uploaded.name} to Google Drive.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google Drive upload failed.';
      setDriveError(message);
      onNotify?.(message);
    } finally {
      setDriveUploading(null);
    }
  };

  const evaluateMath = () => {
    try {
      if (!/^[0-9+\-*/().\s%^]+$/.test(mathExpr)) {
        setMathOutput('Invalid expression: only numeric arithmetic operators allowed.');
        return;
      }
      const sanitized = mathExpr.replace(/\^/g, '**');
      // Deterministic arithmetic evaluation without arbitrary globals
      const fn = new Function(`"use strict"; return (${sanitized});`);
      const val = fn();
      setMathOutput(String(val));
    } catch {
      setMathOutput('Syntax error in mathematical expression.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-[#FFD600]" />
            <h3 className="font-display font-bold text-sm text-white">
              Deterministic Math Verifier Tool
            </h3>
          </div>
          <p className="text-xs text-neutral-400">
            Used by the Mathematician and Verifier roles to verify numeric formulas deterministically.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={mathExpr}
              onChange={(e) => setMathExpr(e.target.value)}
              className="flex-1 rounded-xl bg-[#090909] border border-neutral-800 px-3 py-2 text-xs font-mono text-white"
            />
            <button
              type="button"
              onClick={evaluateMath}
              className="px-4 py-2 rounded-xl bg-[#FFD600] text-black text-xs font-semibold"
            >
              Verify
            </button>
          </div>
          <div className="text-xs font-mono text-[#35D96B] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            Verified Result: {mathOutput}
          </div>
        </div>

        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#FFD600]" />
            <h3 className="font-display font-bold text-sm text-white">
              Complete Project &amp; Netlify Export
            </h3>
          </div>
          <p className="text-xs text-neutral-400">
            Download the pre-built static <code>dist/</code> bundle for Netlify Drop, download the complete full-stack archive, or upload directly to your Google Drive.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/export-project.zip"
              download="apiks-platform-netlify.zip"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FFD600] text-black text-xs font-semibold hover:bg-[#FFF59D]"
            >
              <Download className="w-4 h-4" />
              Complete Project (.zip)
            </a>
            <a
              href="/api/export-netlify-dist.zip"
              download="apiks-netlify-drop-dist.zip"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-neutral-900 border border-[#FFD600]/50 text-[#FFD600] text-xs font-semibold hover:bg-neutral-800"
            >
              <Download className="w-4 h-4" />
              Netlify Static Build (dist.zip)
            </a>
          </div>
          <div className="flex flex-wrap gap-2 pt-1 border-t border-neutral-800/80">
            <button
              type="button"
              disabled={driveUploading !== null}
              onClick={() => handleSaveToDrive('dist')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white text-neutral-900 text-xs font-semibold hover:bg-neutral-200 disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              {driveUploading === 'dist'
                ? 'Uploading dist.zip to Google Drive...'
                : 'Save Netlify Build (dist.zip) to Google Drive'}
            </button>
            <button
              type="button"
              disabled={driveUploading !== null}
              onClick={() => handleSaveToDrive('project')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#090909] border border-neutral-700 text-neutral-200 text-xs font-semibold hover:border-[#FFD600]/60 disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              {driveUploading === 'project'
                ? 'Uploading project.zip to Google Drive...'
                : 'Save Complete Project (.zip) to Google Drive'}
            </button>
          </div>
          {driveError && (
            <p className="text-xs text-[#FF6B6B]">{driveError}</p>
          )}
          {driveResult && (
            <div className="rounded-xl bg-[#090909] border border-[#35D96B]/40 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-[#35D96B] font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  Saved {driveResult.name} to Google Drive
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(driveResult.webContentLink);
                    setCopiedLink(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-neutral-900 border border-neutral-700 text-neutral-200 hover:text-white"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-[#35D96B]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLink ? 'Copied' : 'Copy Download Link'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <a
                  href={driveResult.webContentLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#FFD600] hover:underline font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  Google Drive Direct Download Link
                </a>
                <a
                  href={driveResult.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-neutral-300 hover:text-white hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open in Google Drive
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      <CodingWorkspace initialFiles={codingFiles} />
    </div>
  );
};

export const StatisticsView: React.FC<{
  providers: AIProviderConfig[];
  dailySpendUsd: number;
  monthlySpendUsd: number;
}> = ({ providers, dailySpendUsd, monthlySpendUsd }) => {
  const totalTokens = providers.reduce((s, p) => s + p.stats.totalTokens, 0);
  const totalSuccess = providers.reduce((s, p) => s + p.stats.successfulTasks, 0);
  const totalFail = providers.reduce((s, p) => s + p.stats.failedTasks, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
          <div className="text-xs text-neutral-400">Tracked tokens (known + est.)</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
            {totalTokens.toLocaleString()}
          </div>
        </div>
        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
          <div className="text-xs text-neutral-400">Success Reliability</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-[#35D96B] mt-1">
            {totalSuccess + totalFail > 0
              ? `${Math.round((totalSuccess / (totalSuccess + totalFail)) * 100)}%`
              : '—'}
          </div>
        </div>
        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
          <div className="text-xs text-neutral-400">Daily Estimated Spend</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-[#FFD600] mt-1">
            ${dailySpendUsd.toFixed(4)}
          </div>
        </div>
        <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
          <div className="text-xs text-neutral-400">Monthly Estimated Spend</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-white mt-1">
            ${monthlySpendUsd.toFixed(2)}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-neutral-800 bg-[#141414] overflow-hidden">
        <div className="px-4 py-3 border-b border-neutral-800 flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-[#FFD600]" />
          <h3 className="font-display font-bold text-sm text-white">
            Provider Performance & Routing Telemetry
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0D0D0D] text-neutral-400 border-b border-neutral-800">
              <tr>
                <th className="py-2.5 px-4">Agent</th>
                <th className="py-2.5 px-4">Model ID</th>
                <th className="py-2.5 px-4 text-right">Tasks</th>
                <th className="py-2.5 px-4 text-right">Avg Latency</th>
                <th className="py-2.5 px-4 text-right">Tokens</th>
                <th className="py-2.5 px-4 text-right">Disagreements</th>
                <th className="py-2.5 px-4 text-right">Est. Cost</th>
                <th className="py-2.5 px-4 text-right">Quota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800/80">
              {providers.map((p) => (
                <tr key={p.id} className="hover:bg-neutral-900/50">
                  <td className="py-2.5 px-4 font-semibold text-white flex items-center gap-2">
                    <ProviderLogo protocol={p.protocol} size={15} />
                    {p.name}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-neutral-300">{p.modelId}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-neutral-200">
                    {p.stats.successfulTasks} / <span className="text-[#FF3030]">{p.stats.failedTasks}</span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-neutral-200">
                    {p.stats.avgResponseTimeMs} ms
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-neutral-200">
                    {p.stats.totalTokens.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-neutral-300">
                    {p.stats.disagreementCount}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#FFD600]">
                    ${p.stats.totalEstimatedCostUsd.toFixed(4)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {p.quota.remainingPct === null ? 'UNKNOWN' : `${p.quota.remainingPct}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-neutral-800 bg-[#141414] p-4 flex items-center gap-2 text-xs text-neutral-400">
        <Activity className="w-4 h-4 text-[#FFD600] shrink-0" />
        <span>
          Usage is calculated from available saved chat results, not account-wide billing or quota records. Unreported token usage and actual charges may differ. Check the provider dashboard for authoritative limits.
        </span>
      </div>
    </div>
  );
};

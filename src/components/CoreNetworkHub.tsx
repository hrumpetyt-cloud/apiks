import React from 'react';
import { motion } from 'motion/react';
import { Crown, Info } from 'lucide-react';
import { isProviderAvailable } from '../core/logic';
import type {
  AgentRuntimeState,
  AIProviderConfig,
  NetworkParticleEvent,
} from '../types/apiks';
import { ApiksBrandLogo, ProviderLogo } from './ProviderLogo';
import { RobotAvatar } from './RobotAvatar';

interface CoreNetworkHubProps {
  providers: AIProviderConfig[];
  runtimeMap: Record<string, AgentRuntimeState>;
  particles: NetworkParticleEvent[];
  isRunning: boolean;
  completionWaveKey: number;
  isDemo: boolean;
  onInspectAgent: (provider: AIProviderConfig) => void;
  t?: (key: string, fallback: string) => string;
}

export const CoreNetworkHub: React.FC<CoreNetworkHubProps> = ({
  providers,
  runtimeMap,
  particles,
  isRunning,
  completionWaveKey,
  isDemo,
  onInspectAgent,
  t = (_k, fb) => fb,
}) => {
  const half = Math.ceil(providers.length / 2);
  const leftAgents = providers.slice(0, half);
  const rightAgents = providers.slice(half);
  const activeCount = providers.filter(p=>isProviderAvailable(p)&&runtimeMap[p.id]?.animation!=='losing_connection').length;

  const renderAgentCard = (provider: AIProviderConfig, idx: number, side: 'left' | 'right') => {
    const rt = runtimeMap[provider.id];
    const failed = rt?.animation === 'losing_connection';
    const available = isProviderAvailable(provider) && !failed;
    const missingKey = !provider.hasSecret;
    const pct = provider.quota.remainingPct;
    const animation = rt?.animation === 'losing_connection' ? rt.animation : !available ? 'out_of_quota' : rt?.animation ?? 'idle';
    const isWorking =
      available &&
      rt &&
      rt.animation !== 'idle' &&
      rt.animation !== 'finishing' &&
      rt.animation !== 'waiting';

    const quotaBarColor = !available
      ? 'bg-[#FF3030]'
      : pct === null
        ? 'bg-[#35D96B]'
        : pct <= 20
          ? 'bg-[#FF3030]'
          : pct <= 50
            ? 'bg-[#FFF59D]'
            : 'bg-[#FFD600]';

    const borderClass = !available
      ? 'apple-glass-error hover:border-[#FF3030]/75'
      : isWorking
        ? 'apple-glass-gold border-[#FFD600] shadow-[0_0_28px_rgba(255,214,0,0.22)]'
        : 'apple-glass hover:border-[#FFD600]/55';

    const quotaDisplay = rt?.retryAt ? 'Cooldown until '+new Date(rt.retryAt).toLocaleTimeString() : failed ? (rt?.currentTask || 'Request failed') : missingKey
      ? t('error_no_key', 'ERROR · No API Key')
      : provider.status === 'offline'
        ? t('offline', 'Offline')
        : provider.quota.rpdLimit > 0 && pct !== null
          ? `${pct}% (${Math.max(0, provider.quota.rpdLimit - provider.quota.rpdUsed).toLocaleString()} / ${provider.quota.rpdLimit.toLocaleString()})`
          : `${provider.quota.rpdUsed} reqs · ${provider.stats.successfulTasks > 0 ? 'Response verified' : 'Key configured'}`;

    const primaryRole = (isRunning ? rt?.currentRole : undefined) || provider.roles[0] || 'unassigned';
    const latencyText =
      rt?.responseTimeMs || provider.stats.avgResponseTimeMs
        ? `~${((rt?.responseTimeMs || provider.stats.avgResponseTimeMs) / 1000).toFixed(1)}s`
        : !available
          ? 'ERR'
          : 'READY';

    const barWidthPct = !available ? 100 : pct === null ? 100 : Math.max(0, Math.min(100, pct));

    return (
      <button
        key={provider.id}
        type="button"
        onClick={() => onInspectAgent(provider)}
        data-testid={`agent-card-${provider.id}`}
        className={`w-full text-left rounded-2xl px-3.5 py-2.5 transition-all duration-200 flex items-center gap-3 group focus-visible:outline-2 focus-visible:outline-[#FFD600] ${borderClass}`}
      >
        <RobotAvatar
          remainingPct={pct}
          animation={animation}
          size={44}
          label={provider.name}
          hasError={!available}
        />

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <ProviderLogo protocol={provider.protocol} size={14} />
              <span className="font-display font-semibold text-[13px] text-white truncate">
                {provider.name}
              </span>
              {idx === 0 && side === 'left' && available && (
                <Crown className="w-3.5 h-3.5 text-[#FFD600] shrink-0" aria-hidden="true" />
              )}
            </div>
            <span className="text-[10px] font-mono text-neutral-400 truncate max-w-[145px]">
              {provider.modelId}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="px-2 py-0.5 rounded-md bg-black/55 border border-white/[0.08] text-[#FFF59D] font-medium capitalize truncate">
              {primaryRole.replace('_', ' ')}
            </span>
            <span
              className={`font-mono tabular-nums shrink-0 text-[10px] ${
                !available ? 'text-[#FF6B6B]' : 'text-neutral-400'
              }`}
            >
              {latencyText}
            </span>
          </div>

          <div className="space-y-1">
            <div className="h-1.5 w-full rounded-full bg-black/80 overflow-hidden border border-white/[0.06]">
              <div
                className={`h-full transition-all duration-300 ${quotaBarColor} ${!available ? 'opacity-70' : ''}`}
                style={{ width: `${barWidthPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
              <span className={!available ? 'text-[#FF8A8A] truncate' : 'text-neutral-300 truncate'}>
                {quotaDisplay}
              </span>
              <span
                className={`shrink-0 font-semibold ${
                  available ? 'text-[#35D96B]' : 'text-[#FF453A]'
                }`}
              >
                {available
                  ? isWorking
                    ? `${rt?.progress ?? 0}%`
                    : rt?.animation==='idle'&&!rt.connected?'READY':provider.stats.successfulTasks > 0 ? 'OK' : 'SET'
                  : rt?.retryAt?'WAIT':'ERROR'}
              </span>
            </div>
          </div>

          {rt?.currentTask && rt.currentTask !== 'ERROR: No API Key' && (
            <div className={`text-[10px] truncate ${!available ? 'text-[#FF6B6B]' : 'text-[#FFD600]'}`}>
              {rt.currentTask}
            </div>
          )}
        </div>
      </button>
    );
  };

  // Compute SVG particle paths dynamically
  const maxRows = Math.max(leftAgents.length, rightAgents.length, 1);
  const svgHeight = maxRows * 98;

  const getAnchorPoint = (agentId: string): { x: number; y: number } => {
    if (agentId === 'core') return { x: 500, y: svgHeight / 2 };
    const leftIdx = leftAgents.findIndex((p) => p.id === agentId);
    if (leftIdx >= 0) {
      const y = ((leftIdx + 0.5) / leftAgents.length) * svgHeight;
      return { x: 180, y };
    }
    const rightIdx = rightAgents.findIndex((p) => p.id === agentId);
    if (rightIdx >= 0) {
      const y = ((rightIdx + 0.5) / rightAgents.length) * svgHeight;
      return { x: 820, y };
    }
    return { x: 500, y: svgHeight / 2 };
  };

  const statusTone = isDemo
    ? 'text-[#FFD600] bg-[#FFD600]/10 border-[#FFD600]/30'
    : activeCount > 0
      ? 'text-[#35D96B] bg-[#35D96B]/10 border-[#35D96B]/30'
      : 'text-[#FF453A] bg-[#FF453A]/10 border-[#FF453A]/35';

  const statusLabel = isDemo
    ? 'DEMO SIMULATION'
    : activeCount > 0
      ? `READY · ${activeCount} AVAILABLE`
      : 'NO AGENTS READY';

  return (
    <section
      aria-label="APIK's CORE Collective Network"
      className="relative rounded-[24px] apple-glass-gold p-4 lg:p-5 overflow-hidden apiks-grid-bg"
      data-testid="core-network-hub"
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-2">
          <h2 className="font-display font-bold text-base text-white tracking-tight">
            APIK&apos;s CORE
          </h2>
          <span className="text-xs text-neutral-400">· Multi-Agent Intelligence</span>
          <Info className="w-3.5 h-3.5 text-neutral-500" aria-hidden="true" />
        </div>
        <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums">
          <span className={`px-2.5 py-0.5 rounded-full border font-semibold ${statusTone}`}>
            {statusLabel}
          </span>
          <span className="text-neutral-400">
            {activeCount} / {providers.length} {t('active_ais', 'Connected AIs')}
          </span>
        </div>
      </div>

      {/* Main 3-column hub layout */}
      <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_216px_minmax(0,1fr)] gap-3.5 items-center">
        {/* SVG Network Conduits & Real-Time Particle Overlay (desktop) */}
        <svg
          viewBox={`0 0 1000 ${svgHeight}`}
          preserveAspectRatio="none"
          className="hidden lg:block absolute inset-0 w-full h-full pointer-events-none z-0"
          aria-hidden="true"
        >
          <defs>
            <filter id="apiks-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {leftAgents.map((agent, i) => {
            const y1 = ((i + 0.5) / leftAgents.length) * svgHeight;
            const y2 = svgHeight / 2;
            const avail = isProviderAvailable(agent);
            const active = runtimeMap[agent.id]?.animation && runtimeMap[agent.id].animation !== 'idle';
            return (
              <path
                key={`link-l-${agent.id}`}
                d={`M 270 ${y1} C 380 ${y1}, 390 ${y2}, 440 ${y2}`}
                fill="none"
                stroke={!avail ? '#FF3030' : active ? '#FFD600' : 'rgba(255,214,0,0.32)'}
                strokeWidth={!avail ? 1.5 : active ? 2.8 : 1.8}
                strokeDasharray={!avail ? '5 5' : undefined}
                filter={active ? 'url(#apiks-glow)' : undefined}
              />
            );
          })}

          {rightAgents.map((agent, i) => {
            const y1 = ((i + 0.5) / rightAgents.length) * svgHeight;
            const y2 = svgHeight / 2;
            const avail = isProviderAvailable(agent);
            const active = runtimeMap[agent.id]?.animation && runtimeMap[agent.id].animation !== 'idle';
            return (
              <path
                key={`link-r-${agent.id}`}
                d={`M 730 ${y1} C 620 ${y1}, 610 ${y2}, 560 ${y2}`}
                fill="none"
                stroke={!avail ? '#FF3030' : active ? '#FFD600' : 'rgba(255,214,0,0.32)'}
                strokeWidth={!avail ? 1.5 : active ? 2.8 : 1.8}
                strokeDasharray={!avail ? '5 5' : undefined}
                filter={active ? 'url(#apiks-glow)' : undefined}
              />
            );
          })}

          {/* Real backend-driven traveling particles */}
          {particles.map((pt) => {
            const from = getAnchorPoint(pt.fromId);
            const to = getAnchorPoint(pt.toId);
            const color =
              pt.kind === 'error'
                ? '#FF3030'
                : pt.kind === 'debate'
                  ? '#FFF59D'
                  : pt.kind === 'verify'
                    ? '#35D96B'
                    : '#FFD600';
            return (
              <motion.g key={pt.id} initial={{x:from.x,y:from.y,opacity:1}} animate={{x:to.x,y:to.y,opacity:0.25}} transition={{duration:0.85,ease:'easeInOut'}}>
                <rect x={-9} y={-7} width={18} height={14} rx={3} fill="#090909" stroke={color} strokeWidth={2} filter="url(#apiks-glow)"/>
                <path d="M-5 -3 H5 M-5 1 H5 M-5 4 H1" stroke={color} strokeWidth={1.4}/>
              </motion.g>
            );
          })}
        </svg>

        {/* Left Agents */}
        <div className="relative z-10 min-w-0 space-y-2">
          {leftAgents.map((p, i) => renderAgentCard(p, i, 'left'))}
        </div>

        {/* Central CORE Ring */}
        <div className="relative z-10 flex items-center justify-center py-2">
          <div className="relative w-44 h-44 flex items-center justify-center">
            {completionWaveKey > 0 && (
              <div
                key={completionWaveKey}
                className="absolute inset-0 rounded-full border-2 border-[#35D96B] animate-completion-wave pointer-events-none"
              />
            )}
            {/* Outer segmented ring */}
            <svg
              viewBox="0 0 220 220"
              className={`absolute inset-0 w-full h-full ${isRunning ? 'animate-core-spin' : ''}`}
              aria-hidden="true"
            >
              <circle
                cx="110"
                cy="110"
                r="100"
                fill="none"
                stroke="#FFD600"
                strokeOpacity="0.45"
                strokeWidth="2"
                strokeDasharray="18 8 6 8"
              />
              <circle
                cx="110"
                cy="110"
                r="88"
                fill="none"
                stroke="#FFF59D"
                strokeOpacity="0.25"
                strokeWidth="1.5"
                strokeDasharray="6 10"
              />
            </svg>
            <svg
              viewBox="0 0 220 220"
              className={`absolute inset-0 w-full h-full ${isRunning ? 'animate-core-spin-reverse' : ''}`}
              aria-hidden="true"
            >
              <circle
                cx="110"
                cy="110"
                r="76"
                fill="none"
                stroke="#FFD600"
                strokeOpacity="0.7"
                strokeWidth="2.5"
                strokeDasharray="42 22"
              />
            </svg>

            {/* Core Hub Center */}
            <div
              className={`relative w-32 h-32 rounded-full bg-[#070709]/95 border-2 flex flex-col items-center justify-center text-center px-2 ${
                activeCount === 0 && !isDemo
                  ? 'border-[#FF453A] shadow-[0_0_32px_rgba(255,69,58,0.28)]'
                  : 'border-[#FFD600] shadow-[0_0_38px_rgba(255,214,0,0.3)]'
              }`}
            >
              <ApiksBrandLogo size={30} />
              <span className="mt-1 font-display font-extrabold text-sm tracking-tight text-white">
                APIK&apos;s
              </span>
              <span
                className={`font-display font-bold text-xs tracking-widest ${
                  activeCount === 0 && !isDemo ? 'text-[#FF453A]' : 'text-[#FFD600]'
                }`}
              >
                CORE
              </span>
              <span
                className={`mt-0.5 text-[10px] font-mono tabular-nums ${
                  activeCount === 0 && !isDemo ? 'text-[#FF8A8A]' : 'text-neutral-400'
                }`}
              >
                {isRunning
                  ? t('executing', 'Executing...')
                  : activeCount === 0 && !isDemo
                    ? 'No API Keys'
                    : `${activeCount} Active AI`}
              </span>
            </div>
          </div>
        </div>

        {/* Right Agents */}
        <div className="relative z-10 min-w-0 space-y-2">
          {rightAgents.map((p, i) => renderAgentCard(p, i, 'right'))}
        </div>
      </div>
    </section>
  );
};

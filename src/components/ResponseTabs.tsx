import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  Maximize2,
  Minimize2,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileText,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  Scale,
  Users,
} from 'lucide-react';
import type {
  ChatMessage,
  CoreTask,
  CouncilMessage,
  ExecutionSummary,
} from '../types/apiks';
import { ProviderLogo } from './ProviderLogo';

export type ResponseTabId = 'final' | 'council' | 'activity' | 'summary';

interface ResponseTabsProps {
  activeTab: ResponseTabId;
  messages: ChatMessage[];
  chatId: string;
  expanded: boolean;
  onExpand: () => void;
  onTabChange: (tab: ResponseTabId) => void;
  streamingText: string;
  lastAssistantMessage?: ChatMessage;
  liveSummary?: ExecutionSummary;
  liveCouncil: CouncilMessage[];
  liveTasks: CoreTask[];
  isRunning: boolean;
  isCouncilPaused: boolean;
  onToggleCouncilPause: () => void;
  onRegenerate: () => void;
  onBranchChat: () => void;
  onExportChat: () => void;
  onOpenCodingFiles: (files: Record<string, string>) => void;
  t: (key: string, fallback: string) => string;
}

export const ResponseTabs: React.FC<ResponseTabsProps> = ({
  activeTab,
  messages,
  chatId,
  expanded,
  onExpand,
  onTabChange,
  streamingText,
  lastAssistantMessage,
  liveSummary,
  liveCouncil,
  liveTasks,
  isRunning,
  isCouncilPaused,
  onToggleCouncilPause,
  onRegenerate,
  onBranchChat,
  onExportChat,
  onOpenCodingFiles,
  t,
}) => {
  const [copied, setCopied] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const [showBottom, setShowBottom] = useState(false);

  const answerText = isRunning
    ? streamingText
    : lastAssistantMessage?.content || streamingText;

  const councilMessages = isRunning
    ? liveCouncil
    : lastAssistantMessage?.councilLog || liveCouncil;

  const summary: ExecutionSummary | undefined = isRunning?liveSummary:lastAssistantMessage?.executionSummary;
  const tasks = isRunning ? liveTasks : summary?.tasks || liveTasks;
  const isDemo = Boolean(summary?.isDemo ?? councilMessages[0]?.isDemo);

  const jumpBottom = () => {
    if(contentRef.current) contentRef.current.scrollTop = contentRef.current.scrollHeight;
    followRef.current = true;
    setShowBottom(false);
  };
  useEffect(() => { followRef.current = true; jumpBottom(); }, [chatId, activeTab, expanded]);
  useEffect(() => {
    if (followRef.current) jumpBottom();
  }, [messages.length, streamingText, councilMessages.length, tasks.length]);
  const handleCopy = async () => {
    if (!answerText) return;
    await navigator.clipboard.writeText(answerText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const tabs: Array<{ id: ResponseTabId; label: string; icon: React.ReactNode }> = [
    { id: 'final', label: t('tab_final_answer', 'Final Answer'), icon: <FileText className="w-4 h-4" /> },
    { id: 'council', label: t('tab_ai_council', 'AI Council (Discussion)'), icon: <Users className="w-4 h-4" /> },
    { id: 'activity', label: t('tab_agent_activity', 'Agent Activity'), icon: <Activity className="w-4 h-4" /> },
    { id: 'summary', label: t('tab_execution_summary', 'Execution Summary'), icon: <Scale className="w-4 h-4" /> },
  ];

  return (
    <section className={"rounded-[24px] apple-glass overflow-hidden flex flex-col relative " + (expanded ? "flex-1 min-h-0" : "")}>
      {/* 4-Tab Bar */}
      <div
        role="tablist"
        aria-label="Response Visualization Tabs"
        className="flex flex-wrap items-center gap-1.5 p-2 bg-black/45 border-b border-white/[0.07]"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                active
                  ? 'bg-[#FFD600] text-black shadow-sm'
                  : 'text-neutral-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}

        <div className="ml-auto flex items-center gap-2 pr-2 text-xs font-mono">
          <button type="button" onClick={onExpand} title={expanded ? 'Collapse (Esc)' : 'Expand chat'} aria-label={expanded ? 'Collapse chat' : 'Expand chat'} className="p-2 rounded-lg border border-neutral-700 text-[#FFD600] hover:bg-[#FFD600]/10">
            {expanded ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}
          </button>
          {isDemo && (
            <span className="px-2.5 py-0.5 rounded-full bg-[#FFD600]/15 text-[#FFD600] border border-[#FFD600]/30">
              DEMO
            </span>
          )}
        </div>
      </div>

      {/* Tab Content */}
      <div ref={contentRef} onScroll={() => {const e=contentRef.current;if(e){const near=e.scrollHeight-e.scrollTop-e.clientHeight<60;followRef.current=near;setShowBottom(!near);}}} className={"p-4 min-h-[176px] overflow-y-auto overscroll-contain " + (expanded ? "flex-1 min-h-0" : "max-h-[55vh]")}>
        {activeTab === 'final' && (
          <div className="space-y-4">
            {messages.filter(m => isRunning || m.id !== lastAssistantMessage?.id).map(m => <article key={m.id} className={'rounded-xl border p-3 break-words ' + (m.role === 'user' ? 'ml-6 bg-[#FFD600]/10 border-[#FFD600]/20' : 'mr-6 bg-[#101012] border-neutral-800')}>
              <div className="mb-2 text-[10px] uppercase tracking-wider text-neutral-400">{m.role === 'user' ? 'You' : m.role === 'assistant' ? "APIK's" : 'System'}</div>
              <div className="prose prose-invert prose-sm max-w-none overflow-x-auto"><ReactMarkdown remarkPlugins={[remarkGfm,remarkMath]} rehypePlugins={[rehypeKatex]}>{m.content}</ReactMarkdown></div>
            </article>)}
            {!answerText ? (
              <div className="text-center py-10 space-y-2">
                <p className="text-sm text-neutral-300 font-medium">
                  Submit a prompt below to launch APIK&apos;s CORE collective orchestration.
                </p>
                <p className="text-xs text-neutral-500">
                  Switch between Final Answer, AI Council, Agent Activity, and Execution Summary at any time during execution.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-800/80">
                  {(() => {
                    const isApiError =
                      !isRunning &&
                      (summary?.activeAgentCount === 0 ||
                        /^(###\s*)?(API ?Error|Backend error|Sign-in required)/i.test(answerText));
                    return isApiError ? (
                      <div className="flex items-center gap-2 text-xs text-[#FF6B6B] font-semibold">
                        <AlertTriangle className="w-4 h-4 text-[#FF453A]" />
                        <span>API request failed</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-neutral-400">
                        <CheckCircle2 className="w-4 h-4 text-[#35D96B]" />
                        <span>{isRunning ? 'Receiving response...' : summary?.warnings?.length ? 'Response ready — see warnings' : 'Response ready'}</span>
                      </div>
                    );
                  })()}
                  <div className="flex items-center gap-1.5">
                    {summary?.codingFiles && (
                      <button
                        type="button"
                        onClick={() => onOpenCodingFiles(summary.codingFiles!)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#FFD600] text-black text-xs font-semibold hover:bg-[#FFF59D]"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        Open Coding IDE
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-neutral-900 border border-neutral-800 text-xs text-neutral-200 hover:border-[#FFD600]/50"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-[#35D96B]" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={onRegenerate}
                      disabled={isRunning}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-neutral-900 border border-neutral-800 text-xs text-neutral-200 hover:border-[#FFD600]/50 disabled:opacity-40"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={onBranchChat}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-neutral-900 border border-neutral-800 text-xs text-neutral-200 hover:border-[#FFD600]/50"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      Branch
                    </button>
                    <button
                      type="button"
                      onClick={onExportChat}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-neutral-900 border border-neutral-800 text-xs text-neutral-200 hover:border-[#FFD600]/50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export
                    </button>
                  </div>
                </div>

                <div className="prose prose-invert prose-sm max-w-none prose-headings:font-display prose-headings:text-white prose-a:text-[#FFD600] prose-code:text-[#FFF59D] prose-pre:bg-[#090909] prose-pre:border prose-pre:border-neutral-800">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                    {answerText}
                  </ReactMarkdown>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'council' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-800">
              <div className="flex items-center gap-2">
                <span className="font-display font-semibold text-sm text-white">
                  AI Council — Collective Thinking
                </span>
                <span className="text-xs font-mono text-neutral-400">
                  {councilMessages.length} exchanges
                </span>
              </div>
              {isRunning && (
                <button
                  type="button"
                  onClick={onToggleCouncilPause}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-neutral-900 border border-neutral-700 text-xs text-neutral-200 hover:border-[#FFD600]"
                >
                  {isCouncilPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {isCouncilPaused ? 'Resume Feed' : 'Pause Feed'}
                </button>
              )}
            </div>

            {councilMessages.length === 0 ? (
              <p className="text-xs text-neutral-400 py-6 text-center">
                No AI Council deliberation logged yet. Send a request with Medium, High, or Maximum effort to observe multi-agent debate.
              </p>
            ) : (
              <div className="space-y-2.5">
                {councilMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                      msg.isDisagreement
                        ? 'border-[#FF3030]/40 bg-[#1B0C0C]'
                        : msg.isFinalDecision
                          ? 'border-[#35D96B]/40 bg-[#0B1910]'
                          : 'border-neutral-800 bg-[#0D0D0D]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ProviderLogo protocol={msg.protocol} size={15} />
                        <span className="font-semibold text-white">{msg.agentName}</span>
                        <span className="text-neutral-400 capitalize">({msg.role.replace('_', ' ')})</span>
                        <span className="font-mono text-[10px] text-[#FFD600]">Round {msg.round}</span>
                        {msg.isDisagreement && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#FF3030]">
                            <AlertTriangle className="w-3 h-3" /> Conflict Flagged
                          </span>
                        )}
                        {msg.isCorrection && (
                          <span className="text-[10px] text-[#35D96B]">Corrected</span>
                        )}
                        {msg.verified && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#35D96B]">
                            <CheckCircle2 className="w-3 h-3" /> Verified
                          </span>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-neutral-500">
                        {msg.timestamp}
                      </span>
                    </div>
                    <p className="text-neutral-200 leading-relaxed">{msg.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'activity' && (
          <div className="space-y-2.5">
            {tasks.length === 0 ? (
              <p className="text-xs text-neutral-400 py-8 text-center">
                Structured subtask objects (Task ID, Dependencies, Budget, Status) appear here during orchestration.
              </p>
            ) : (
              tasks.map((task) => (
                <div
                  key={task.taskId}
                  className="rounded-xl border border-neutral-800 bg-[#0D0D0D] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[#FFD600]">{task.taskId}</span>
                      <span className="font-semibold text-white truncate">{task.title}</span>
                    </div>
                    <div className="text-neutral-400 flex flex-wrap gap-2">
                      <span>Agent: <strong className="text-neutral-200">{task.assignedAgentId}</strong></span>
                      <span>·</span>
                      <span>Role: <strong className="text-neutral-200 capitalize">{task.assignedRole.replace('_', ' ')}</strong></span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">Max {task.budget.maxTokens.toLocaleString()} tok</span>
                    </div>
                    {task.error && <p className="text-[#FF3030]">{task.error}</p>}
                  </div>
                  <span
                    className={`font-mono text-[11px] uppercase px-2 py-1 rounded shrink-0 ${
                      task.status === 'completed'
                        ? 'bg-[#35D96B]/15 text-[#35D96B]'
                        : task.status === 'running'
                          ? 'bg-[#FFD600]/20 text-[#FFD600]'
                          : task.status === 'redistributed'
                            ? 'bg-amber-500/20 text-amber-300'
                            : task.status === 'failed'
                              ? 'bg-[#FF3030]/20 text-[#FF3030]'
                              : 'bg-neutral-800 text-neutral-400'
                    }`}
                  >
                    {task.status}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'summary' && (
          <div className="space-y-4 text-xs">
            {!summary ? (
              <p className="text-neutral-400 py-8 text-center">
                Execution metrics, cost distinctions (estimated vs actual), and disagreement resolution reports appear once a run finishes.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-[#0D0D0D] border border-neutral-800 p-3">
                    <div className="text-neutral-400">Known + estimated tokens</div>
                    <div className="font-mono tabular-nums text-base font-bold text-white mt-1">
                      {summary.totalTokens.toLocaleString()}
                    </div>
                    {summary.reportedTokens!==undefined&&<div className="text-[10px] text-neutral-500 mt-1">{summary.reportedTokens.toLocaleString()} reported · {(summary.estimatedTokens||0).toLocaleString()} estimated</div>}
                  </div>
                  <div className="rounded-xl bg-[#0D0D0D] border border-neutral-800 p-3">
                    <div className="text-neutral-400">Estimated Cost</div>
                    <div className="font-mono tabular-nums text-base font-bold text-[#FFD600] mt-1">
                      ${summary.estimatedCostUsd.toFixed(4)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0D0D0D] border border-neutral-800 p-3">
                    <div className="text-neutral-400">Actual Reported Cost</div>
                    <div className="font-mono tabular-nums text-base font-bold text-white mt-1">
                      {summary.actualCostUsd === null ? 'Unknown' : `$${summary.actualCostUsd.toFixed(4)}`}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0D0D0D] border border-neutral-800 p-3">
                    <div className="text-neutral-400">Duration</div>
                    <div className="font-mono tabular-nums text-base font-bold text-[#35D96B] mt-1">
                      {(summary.durationMs / 1000).toFixed(2)}s
                    </div>
                  </div>
                </div>
                {summary.usage&&summary.usage.length>0&&<div className="rounded-xl border border-neutral-800 bg-[#0D0D0D] p-3 space-y-2 overflow-x-auto">
                  <div className="font-semibold text-[#FFD600]">Provider usage · {summary.usage.length} attempts</div>
                  <table className="w-full text-left text-xs"><thead className="text-neutral-400"><tr><th>Agent / model</th><th>Tokens</th><th>Est. USD</th><th>Reported USD</th><th>Result</th></tr></thead><tbody>
                  {summary.usage.map((u,i)=><tr key={i} className="border-t border-neutral-800"><td className="py-2 pr-2">{u.providerName}<div className="text-[10px] text-neutral-500 break-all">{u.model}</div></td><td>{u.tokens===null?'Unknown':u.tokens.toLocaleString()+(u.tokenSource==='estimated'?' est.':'')}{u.inputTokens!==undefined&&<div className="text-[10px] text-neutral-500">{u.inputTokens} in / {u.outputTokens??'—'} out</div>}</td><td>{u.estimatedCostUsd===null?'—':'
                  <div>Mode: <strong className="text-white">{summary.mode}</strong> · Effort: <strong className="text-white uppercase">{summary.effort}</strong> · Strategy: <strong className="text-white">{summary.budgetStrategy}</strong></div>
                  <div>Active Agents: <strong>{summary.activeAgentCount}</strong> · Disagreements Resolved: <strong>{summary.disagreementsResolved}</strong> · Redistributed Tasks: <strong>{summary.redistributedTasks}</strong></div>
                  {summary.warnings.length > 0 && (
                    <div className="text-[#FF3030] pt-1">
                      Warnings: {summary.warnings.join(' | ')}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {showBottom && <button type="button" onClick={jumpBottom} title="Scroll to latest message" className="absolute right-4 bottom-4 rounded-full bg-[#FFD600] text-black shadow-lg p-2.5"><ArrowDown size={18}/></button>}
    </section>
  );
};
+u.estimatedCostUsd.toFixed(6)}</td><td>{u.actualCostUsd===null?'Unknown':'
                  <div>Mode: <strong className="text-white">{summary.mode}</strong> · Effort: <strong className="text-white uppercase">{summary.effort}</strong> · Strategy: <strong className="text-white">{summary.budgetStrategy}</strong></div>
                  <div>Active Agents: <strong>{summary.activeAgentCount}</strong> · Disagreements Resolved: <strong>{summary.disagreementsResolved}</strong> · Redistributed Tasks: <strong>{summary.redistributedTasks}</strong></div>
                  {summary.warnings.length > 0 && (
                    <div className="text-[#FF3030] pt-1">
                      Warnings: {summary.warnings.join(' | ')}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {showBottom && <button type="button" onClick={jumpBottom} title="Scroll to latest message" className="absolute right-4 bottom-4 rounded-full bg-[#FFD600] text-black shadow-lg p-2.5"><ArrowDown size={18}/></button>}
    </section>
  );
};
+u.actualCostUsd.toFixed(6)}</td><td className={u.status==='success'?'text-green-400':'text-red-400'}>{u.status==='success'?'OK':u.error||'Failed'}</td></tr>)}
                  </tbody></table>
                  <div className="text-neutral-500 text-[10px]">Free-tier cost is an estimate unless reported by the provider. Failed or cancelled requests may have unreported token usage.</div>
                </div>}
                <div className="rounded-xl bg-[#0D0D0D] border border-neutral-800 p-3 space-y-1 text-neutral-300">
                  <div>Mode: <strong className="text-white">{summary.mode}</strong> · Effort: <strong className="text-white uppercase">{summary.effort}</strong> · Strategy: <strong className="text-white">{summary.budgetStrategy}</strong></div>
                  <div>Active Agents: <strong>{summary.activeAgentCount}</strong> · Disagreements Resolved: <strong>{summary.disagreementsResolved}</strong> · Redistributed Tasks: <strong>{summary.redistributedTasks}</strong></div>
                  {summary.warnings.length > 0 && (
                    <div className="text-[#FF3030] pt-1">
                      Warnings: {summary.warnings.join(' | ')}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {showBottom && <button type="button" onClick={jumpBottom} title="Scroll to latest message" className="absolute right-4 bottom-4 rounded-full bg-[#FFD600] text-black shadow-lg p-2.5"><ArrowDown size={18}/></button>}
    </section>
  );
};

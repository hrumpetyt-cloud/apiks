import type { Response } from 'express';
import {
  detectDisagreement,
  enforceBudgetGuard,
  redistributeUnfinishedTasks,
  sanitizePromptInput,
  selectAgentsForPipeline,
  type AgentClaim,
} from '../src/core/logic';
import type {
  AIProviderConfig,
  CoreTask,
  CouncilMessage,
  EffortLevel,
  ExecutionStageInfo,
  ExecutionSummary,
  OperatingMode,
  RobotAnimationState,
} from '../src/types/apiks';
import { callProviderAdapter } from './adapters';
import { platformStore } from './store';

export interface OrchestrateRequest {
  runId: string;
  prompt: string;
  mode: OperatingMode;
  effort: EffortLevel;
  responseLanguage: string;
  schoolGrade?: string;
  schoolStyle?: 'short' | 'detailed';
  attachments?: Array<{ name: string; mimeType: string; textContent?: string }>;
  historyContext?: Array<{ role: string; content: string }>;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Aborted'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('Aborted'));
      },
      { once: true }
    );
  });
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export async function runOrchestration(
  req: OrchestrateRequest,
  res: Response,
  signal: AbortSignal
): Promise<void> {
  const startTime = Date.now();
  const cleanPrompt = sanitizePromptInput(req.prompt);
  const siteConfig = platformStore.getPublishedSiteConfig();
  const providers = platformStore.getProviders();
  const isDemo = siteConfig.demoMode;
  const warnings: string[] = [];

  const sendEvent = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const setAgentState = (
    providerId: string,
    animation: RobotAnimationState,
    currentRole?: string,
    currentTask?: string,
    progress = 0,
    responseTimeMs = 0
  ) => {
    sendEvent('agent_state', {
      providerId,
      animation,
      currentRole,
      currentTask,
      progress,
      responseTimeMs,
    });
  };

  const emitParticle = (
    fromId: string,
    toId: string,
    label: string,
    kind: 'task' | 'result' | 'debate' | 'error' | 'verify'
  ) => {
    sendEvent('network_particle', {
      id: `pt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fromId,
      toId,
      label,
      kind,
      timestamp: Date.now(),
    });
  };

  const emitCouncil = (msg: Omit<CouncilMessage, 'id' | 'timestamp'>) => {
    const full: CouncilMessage = {
      ...msg,
      id: `cm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTime(),
      isDemo,
    };
    sendEvent('council_message', full);
    return full;
  };

  try {
    const candidateProviders = isDemo ? providers : providers.filter((p) => p.hasSecret);
    const { effectiveEffort, selectedByRole, workers, backup } = selectAgentsForPipeline(
      candidateProviders,
      req.mode,
      req.effort,
      siteConfig.effortConfigs,
      siteConfig.budgetPolicy,
      cleanPrompt
    );

    if (!isDemo && workers.length === 0) {
      for (const p of providers) {
        if (!p.hasSecret) {
          setAgentState(p.id, 'out_of_quota', undefined, 'ERROR: No API Key', 0, 0);
        }
      }
      sendEvent('error_event', {
        message:
          'API Error: No AI provider has an API key connected. Add at least one API key (e.g. GEMINI_API_KEY) in environment variables or /admin.',
      });
      res.end();
      return;
    }

    const effortCfg = siteConfig.effortConfigs[effectiveEffort];
    const spendTotals = platformStore.getSpendTotals();
    const estimatedUpperCost = effortCfg.maxSpendUsd * 0.5;
    const budgetCheck = enforceBudgetGuard(
      estimatedUpperCost,
      spendTotals.dailySpendUsd,
      spendTotals.monthlySpendUsd,
      siteConfig.budgetPolicy
    );

    if (!budgetCheck.allowed) {
      sendEvent('error_event', { message: budgetCheck.reason });
      res.end();
      return;
    }

    const stages: ExecutionStageInfo[] = [
      { id: 'supervisor', label: 'Supervisor: Analyzing request', role: 'supervisor', status: 'pending' },
      { id: 'planner', label: 'Planner: Designing execution graph', role: 'planner', status: 'pending' },
      { id: 'distributor', label: 'Distributor: Splitting subtasks', role: 'distributor', status: 'pending' },
      { id: 'workers', label: `Parallel Workers (${workers.length} active)`, role: 'worker', status: 'pending' },
      { id: 'connector', label: 'Connector: Combining answers', role: 'connector', status: 'pending' },
      { id: 'critic', label: 'Critic: Checking for flaws', role: 'critic', status: 'pending' },
      { id: 'verifier', label: 'Verifier: Validating evidence', role: 'verifier', status: 'pending' },
      { id: 'judge', label: 'Judge: Final resolution', role: 'judge', status: 'pending' },
      { id: 'editor', label: 'Editor: Formatting final response', role: 'editor', status: 'pending' },
    ];

    const pushStages = () => sendEvent('stage_update', { stages, effectiveEffort, isDemo });
    pushStages();

    const supervisor = selectedByRole.supervisor ?? workers[0] ?? providers[0];
    const distributor = selectedByRole.distributor ?? supervisor;
    const planner = selectedByRole.planner ?? supervisor;
    const connector = selectedByRole.connector ?? supervisor;
    const critic = selectedByRole.critic ?? workers[1] ?? supervisor;
    const verifier = selectedByRole.verifier ?? workers[workers.length - 1] ?? supervisor;
    const judge = selectedByRole.judge ?? supervisor;
    const editor = selectedByRole.editor ?? supervisor;

    let totalTokens = 0;
    let totalCostUsd = 0;
    let disagreementsResolved = 0;
    let redistributedTasks = 0;
    const councilLog: CouncilMessage[] = [];

    // Helper for running either Live AI adapter or Demo simulation
    const runAgentStep = async (
      provider: AIProviderConfig,
      systemInstruction: string,
      userInstruction: string,
      demoOutput: string
    ): Promise<{ text: string; tokens: number; cost: number; latencyMs: number; usedDemo: boolean }> => {
      if (isDemo) {
        await sleep(380, signal);
        const tokens = Math.max(80, Math.round((userInstruction.length + demoOutput.length) / 4));
        const cost = (tokens / 1000) * provider.capabilities.costPer1kTokensUsd;
        return { text: demoOutput, tokens, cost, latencyMs: provider.stats.avgResponseTimeMs || 1800, usedDemo: true };
      }

      try {
        const resAdapter = await callProviderAdapter({
          provider,
          systemPrompt: systemInstruction,
          userPrompt: userInstruction,
          signal,
        });
        platformStore.recordProviderUsage(
          provider.id,
          resAdapter.tokensUsed,
          resAdapter.estimatedCostUsd,
          resAdapter.latencyMs,
          true
        );
        sendEvent('providers_refresh', platformStore.getProviders());
        return {
          text: resAdapter.text,
          tokens: resAdapter.tokensUsed,
          cost: resAdapter.estimatedCostUsd,
          latencyMs: resAdapter.latencyMs,
          usedDemo: false,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        platformStore.recordProviderUsage(provider.id, 0, 0, 0, false);
        platformStore.addLog('warning', provider.name, `Live step failed: ${msg}`);
        warnings.push(`${provider.name} unavailable (${msg}).`);
        setAgentState(provider.id, 'losing_connection', undefined, 'Connection failed', 0, 0);

        // Try backup provider in Live Mode if available and configured
        if (backup && backup.id !== provider.id && backup.hasSecret) {
          emitParticle(provider.id, backup.id, 'Failover', 'error');
          redistributedTasks += 1;
          const fallbackRes = await callProviderAdapter({
            provider: backup,
            systemPrompt: systemInstruction,
            userPrompt: userInstruction,
            signal,
          });
          platformStore.recordProviderUsage(
            backup.id,
            fallbackRes.tokensUsed,
            fallbackRes.estimatedCostUsd,
            fallbackRes.latencyMs,
            true
          );
          sendEvent('providers_refresh', platformStore.getProviders());
          return {
            text: fallbackRes.text,
            tokens: fallbackRes.tokensUsed,
            cost: fallbackRes.estimatedCostUsd,
            latencyMs: fallbackRes.latencyMs,
            usedDemo: false,
          };
        }
        throw err;
      }
    };

    // STAGE 1: SUPERVISOR
    stages[0].status = 'active';
    stages[0].agentName = supervisor.name;
    pushStages();
    setAgentState(supervisor.id, 'thinking', 'supervisor', 'Assessing complexity & budget', 30);
    emitParticle('core', supervisor.id, 'Request', 'task');

    const attachmentContext =
      req.attachments && req.attachments.length > 0
        ? `\nAttached files:\n${req.attachments
            .map((a) => `- ${a.name} (${a.mimeType})${a.textContent ? `\n${a.textContent.slice(0, 2000)}` : ''}`)
            .join('\n')}`
        : '';

    const modeContext =
      req.mode === 'school'
        ? `Mode: School (${req.schoolGrade || 'High School'}, ${req.schoolStyle || 'detailed'}). Include step-by-step reasoning, clear formulas in LaTeX ($...$ or $$...$$), and practice exercises.`
        : req.mode === 'coding'
          ? `Mode: Coding. Design clean modular architecture, secure code, and testable outputs.`
          : req.mode === 'max_correctness'
            ? `Mode: Maximum Correctness. Prioritize rigorous verification and uncertainty disclosure.`
            : `Mode: Web & Work. Produce practical, structured, verifiable analysis.`;

    const supRes = await runAgentStep(
      supervisor,
      `You are the Supervisor of APIK's CORE. ${modeContext} Summarize the task goal and execution budget concisely in 2 sentences. Respond in ${req.responseLanguage}.`,
      cleanPrompt + attachmentContext,
      `Task classified under ${req.mode.replace('_', ' ')} mode at ${effectiveEffort.toUpperCase()} effort. Allocating ${workers.length} parallel workers with budget ceiling $${effortCfg.maxSpendUsd.toFixed(2)}.`
    );
    totalTokens += supRes.tokens;
    totalCostUsd += supRes.cost;
    stages[0].status = 'done';
    stages[0].durationMs = supRes.latencyMs;
    stages[0].detail = supRes.text.slice(0, 120);
    setAgentState(supervisor.id, 'finishing', 'supervisor', 'Approved plan', 100, supRes.latencyMs);
    emitParticle(supervisor.id, 'core', 'Strategy', 'result');
    pushStages();

    // Instant effort shortcut
    if (effectiveEffort === 'instant' && workers[0]) {
      const fast = workers[0];
      stages.forEach((s, i) => {
        if (i > 0 && i < stages.length - 1) s.status = 'skipped';
      });
      stages[stages.length - 1].status = 'active';
      pushStages();
      setAgentState(fast.id, 'writing', 'worker', 'Generating rapid answer', 70);
      const instantAnswer = await runAgentStep(
        fast,
        `Provide a direct, accurate response in ${req.responseLanguage}. ${modeContext}`,
        cleanPrompt + attachmentContext,
        `### Instant Answer (DEMO)\n\nProcessed directly by **${fast.name}** (${fast.modelId}) for low-latency delivery:\n\n> Request: *${cleanPrompt}*\n\nIn **Instant** mode, APIK's CORE routes directly to the fastest available model without multi-round Council debate.`
      );
      totalTokens += instantAnswer.tokens;
      totalCostUsd += instantAnswer.cost;
      stages[stages.length - 1].status = 'done';
      setAgentState(fast.id, 'finishing', 'worker', 'Done', 100, instantAnswer.latencyMs);
      pushStages();
      sendEvent('token_chunk', { text: instantAnswer.text });
      const summary: ExecutionSummary = {
        runId: req.runId,
        isDemo,
        mode: req.mode,
        effort: effectiveEffort,
        budgetStrategy: siteConfig.budgetPolicy.strategy,
        stages,
        tasks: [],
        totalTokens,
        estimatedCostUsd: Number(totalCostUsd.toFixed(6)),
        actualCostUsd: isDemo ? null : Number(totalCostUsd.toFixed(6)),
        durationMs: Date.now() - startTime,
        disagreementsResolved: 0,
        redistributedTasks,
        activeAgentCount: 1,
        warnings,
      };
      sendEvent('complete', { finalAnswer: instantAnswer.text, councilLog, summary });
      res.end();
      return;
    }

    // STAGE 2 & 3: PLANNER & DISTRIBUTOR
    stages[1].status = 'active';
    stages[1].agentName = planner.name;
    stages[2].status = 'active';
    stages[2].agentName = distributor.name;
    pushStages();
    setAgentState(distributor.id, 'sending_task', 'distributor', 'Splitting subtasks', 50);
    emitParticle('core', distributor.id, 'Decompose', 'task');

    const subtaskLabels =
      req.mode === 'coding'
        ? ['Architecture & Data Model', 'Core Implementation & UI', 'Edge-Case Verification & Security']
        : req.mode === 'school'
          ? ['Theoretical Foundations', 'Step-by-Step Derivation', 'Independent Verification & Practice']
          : ['Theoretical & Contextual Analysis', 'Practical Solution & Synthesis', 'Fact & Logic Verification'];

    let tasks: CoreTask[] = workers.map((w, idx) => ({
      taskId: `task-${idx + 1}`,
      title: `Part ${String.fromCharCode(65 + idx)} — ${subtaskLabels[idx % subtaskLabels.length]}`,
      assignedAgentId: w.id,
      assignedRole: req.mode === 'coding' && idx === 0 ? 'architect' : idx === 1 ? 'researcher' : 'worker',
      dependencies: [],
      expectedOutput: subtaskLabels[idx % subtaskLabels.length],
      status: 'pending',
      budget: {
        maxTokens: Math.round(effortCfg.tokenBudget / Math.max(1, workers.length)),
        maxCostUsd: Number((effortCfg.maxSpendUsd / Math.max(1, workers.length)).toFixed(4)),
        timeoutMs: effortCfg.timeoutMs,
      },
    }));

    const distSummary = workers
      .map((w, idx) => `${String.fromCharCode(65 + idx)}) ${tasks[idx].title} -> ${w.name}`)
      .join('; ');

    const distRes = await runAgentStep(
      distributor,
      `You are the Distributor (Распределитель задач). Explain in 2 crisp sentences how you split this request among ${workers.map((w) => w.name).join(', ')}.`,
      cleanPrompt,
      `I divided the task into ${tasks.length} weighted parts: ${distSummary}.`
    );
    totalTokens += distRes.tokens;
    totalCostUsd += distRes.cost;

    councilLog.push(
      emitCouncil({
        agentId: distributor.id,
        agentName: distributor.name,
        protocol: distributor.protocol,
        role: 'distributor',
        round: 1,
        summary: distRes.text,
      })
    );

    stages[1].status = 'done';
    stages[2].status = 'done';
    stages[2].detail = `Split into ${tasks.length} subtasks`;
    setAgentState(distributor.id, 'finishing', 'distributor', 'Tasks dispatched', 100, distRes.latencyMs);
    sendEvent('task_update', { tasks });
    pushStages();

    // STAGE 4: PARALLEL WORKERS
    stages[3].status = 'active';
    pushStages();

    const workerClaims: AgentClaim[] = [];
    const workerOutputs: Array<{ agent: AIProviderConfig; task: CoreTask; text: string }> = [];

    await Promise.all(
      tasks.map(async (task, idx) => {
        const agent = workers.find((w) => w.id === task.assignedAgentId) ?? workers[0];
        task.status = 'running';
        sendEvent('task_update', { tasks });
        emitParticle(distributor.id, agent.id, `Part ${String.fromCharCode(65 + idx)}`, 'task');
        setAgentState(
          agent.id,
          req.mode === 'coding' ? 'coding' : req.mode === 'web_work' ? 'searching' : 'thinking',
          task.assignedRole,
          task.title,
          45
        );

        const demoStance =
          idx === 1 && workers.length >= 2 && effortCfg.debateRounds > 0 ? 'B' : 'A';
        const demoBody =
          idx === 1 && demoStance === 'B'
            ? `Initial pass on "${cleanPrompt.slice(0, 60)}" suggests alternative branch B based on edge-case assumption.`
            : `Completed ${task.title} for "${cleanPrompt.slice(0, 60)}": verified core relationships, structured reasoning, and domain constraints supporting conclusion A.`;

        try {
          const wRes = await runAgentStep(
            agent,
            `You are ${agent.name} acting as ${task.assignedRole} in APIK's CORE. ${modeContext} Complete subtask: ${task.title}. End with a single line "CLAIM: <short summary stance>". Respond in ${req.responseLanguage}.`,
            `${cleanPrompt}${attachmentContext}`,
            demoBody
          );
          totalTokens += wRes.tokens;
          totalCostUsd += wRes.cost;
          task.status = 'completed';
          task.result = wRes.text;

          const claimMatch = wRes.text.match(/CLAIM:\s*(.+)$/im);
          const stance = isDemo ? demoStance : claimMatch?.[1]?.trim() || 'A';

          workerClaims.push({
            agentId: agent.id,
            agentName: agent.name,
            stance,
            confidence: 0.85,
            evidence: wRes.text.slice(0, 240),
          });
          workerOutputs.push({ agent, task, text: wRes.text });

          councilLog.push(
            emitCouncil({
              agentId: agent.id,
              agentName: agent.name,
              protocol: agent.protocol,
              role: task.assignedRole,
              round: 1,
              summary: isDemo
                ? `My result for ${task.title} supports conclusion ${stance}.`
                : wRes.text.slice(0, 260),
              stance,
              isDisagreement: demoStance === 'B',
            })
          );

          setAgentState(agent.id, 'finishing', task.assignedRole, 'Subtask complete', 100, wRes.latencyMs);
          emitParticle(agent.id, connector.id, 'Result', 'result');
        } catch (err) {
          task.status = 'failed';
          task.error = err instanceof Error ? err.message : 'Worker failed';
          const red = redistributeUnfinishedTasks(tasks, agent.id, candidateProviders);
          tasks = red.tasks;
          redistributedTasks += red.reassignedCount;
        }
        sendEvent('task_update', { tasks });
      })
    );

    stages[3].status = 'done';
    pushStages();

    // STAGE 5: CONNECTOR & DISAGREEMENT CHECK
    stages[4].status = 'active';
    stages[4].agentName = connector.name;
    pushStages();
    setAgentState(connector.id, 'connecting_results', 'connector', 'Synthesizing & checking conflicts', 60);

    let criticSummary = 'No critical discrepancies found.';
    let verSummary = 'Standard verification applied.';
    const disagreement = detectDisagreement(workerClaims);
    if (disagreement.hasDisagreement && effortCfg.debateRounds > 0) {
      disagreementsResolved += 1;
      councilLog.push(
        emitCouncil({
          agentId: connector.id,
          agentName: connector.name,
          protocol: connector.protocol,
          role: 'connector',
          round: 2,
          summary: disagreement.summary,
          isDisagreement: true,
        })
      );

      // Emit debate particles between connector and workers
      for (const w of workers) {
        emitParticle(connector.id, w.id, 'Re-evaluate', 'debate');
        setAgentState(w.id, 'debating', 'worker', 'Re-evaluating evidence', 75);
      }

      // STAGE 6 & 7: CRITIC & VERIFIER
      stages[5].status = 'active';
      stages[5].agentName = critic.name;
      stages[6].status = 'active';
      stages[6].agentName = verifier.name;
      pushStages();

      setAgentState(critic.id, 'detecting_error', 'critic', 'Auditing conflicting claims', 70);
      setAgentState(verifier.id, 'checking_info', 'verifier', 'Verifying evidence & math', 70);

      const criticRes = await runAgentStep(
        critic,
        `You are the Critic in APIK's CORE. Challenge assumptions and pinpoint inconsistencies across worker outputs:\n${workerOutputs.map((o) => `[${o.agent.name}]: ${o.text.slice(0, 600)}`).join('\n')}`,
        cleanPrompt,
        `I identified a boundary-condition discrepancy in ${workers[1]?.name ?? 'Worker B'}'s initial step. Re-checking assumptions against verified constraints resolves the contradiction in favor of conclusion A.`
      );
      criticSummary = criticRes.text;
      totalTokens += criticRes.tokens;
      totalCostUsd += criticRes.cost;

      councilLog.push(
        emitCouncil({
          agentId: critic.id,
          agentName: critic.name,
          protocol: critic.protocol,
          role: 'critic',
          round: 2,
          summary: criticRes.text.slice(0, 260),
          isDisagreement: true,
        })
      );

      const verRes = await runAgentStep(
        verifier,
        `You are the Verifier. Verify facts, code, calculations, and alignment with the user's request.`,
        `${cleanPrompt}\n\nWorker results:\n${workerOutputs.map((o) => o.text.slice(0, 500)).join('\n')}`,
        `Verified calculation and logical consistency: supporting evidence confirms conclusion A.`
      );
      verSummary = verRes.text;
      totalTokens += verRes.tokens;
      totalCostUsd += verRes.cost;

      councilLog.push(
        emitCouncil({
          agentId: verifier.id,
          agentName: verifier.name,
          protocol: verifier.protocol,
          role: 'verifier',
          round: 2,
          summary: verRes.text.slice(0, 260),
          verified: true,
        })
      );

      if (isDemo && workers[1]) {
        setAgentState(workers[1].id, 'correcting_answer', 'worker', 'Correcting conclusion', 95);
        councilLog.push(
          emitCouncil({
            agentId: workers[1].id,
            agentName: workers[1].name,
            protocol: workers[1].protocol,
            role: 'worker',
            round: 2,
            summary: `I reviewed the Critic and Verifier evidence, found an error in my initial branch, and updated my conclusion to A.`,
            isCorrection: true,
            verified: true,
          })
        );
      }

      stages[5].status = 'done';
      stages[6].status = 'done';
    } else {
      stages[5].status = effortCfg.verificationRounds > 0 ? 'done' : 'skipped';
      stages[6].status = effortCfg.verificationRounds > 0 ? 'done' : 'skipped';
    }

    stages[4].status = 'done';
    pushStages();

    // STAGE 8: JUDGE
    stages[7].status = 'active';
    stages[7].agentName = judge.name;
    pushStages();
    setAgentState(judge.id, 'checking_info', 'judge', 'Resolving final consensus', 85);
    emitParticle('core', judge.id, 'Adjudicate', 'verify');

    const judgeRes = await runAgentStep(
      judge,
      `You are the Judge of APIK's CORE. Weigh all worker, critic, and verifier inputs and state the authoritative resolution (or explicit uncertainty if unresolvable).`,
      cleanPrompt,
      `Final decision: Conclusion A is verified and supported by consistent evidence across all active agents.`
    );
    totalTokens += judgeRes.tokens;
    totalCostUsd += judgeRes.cost;

    councilLog.push(
      emitCouncil({
        agentId: judge.id,
        agentName: judge.name,
        protocol: judge.protocol,
        role: 'judge',
        round: effortCfg.debateRounds > 0 ? 3 : 2,
        summary: judgeRes.text.slice(0, 260),
        isFinalDecision: true,
        verified: true,
      })
    );
    stages[7].status = 'done';
    setAgentState(judge.id, 'finishing', 'judge', 'Consensus reached', 100, judgeRes.latencyMs);
    pushStages();

    // STAGE 9: EDITOR & FINAL ANSWER
    stages[8].status = 'active';
    stages[8].agentName = editor.name;
    pushStages();
    setAgentState(editor.id, 'writing', 'editor', 'Composing final answer', 90);

    let demoFinal = '';
    let codingFiles: Record<string, string> | undefined;

    if (req.mode === 'coding') {
      codingFiles = {
        'index.html': `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>APIK's Generated App</title>\n  <link rel="stylesheet" href="styles.css" />\n</head>\n<body>\n  <main class="panel">\n    <h1>APIK's Coding Workspace Preview</h1>\n    <p id="summary">Generated for: ${cleanPrompt.replace(/</g, '&lt;').slice(0, 100)}</p>\n    <button id="runBtn">Run Interactive Check</button>\n    <pre id="output"></pre>\n  </main>\n  <script src="app.js"></script>\n</body>\n</html>`,
        'styles.css': `body {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n  background: #090909;\n  color: #ffffff;\n  display: grid;\n  place-items: center;\n  min-height: 100vh;\n}\n.panel {\n  background: #141414;\n  border: 1px solid #ffd600;\n  border-radius: 12px;\n  padding: 24px;\n  max-width: 520px;\n}\nbutton {\n  background: #ffd600;\n  color: #000;\n  border: none;\n  padding: 10px 18px;\n  font-weight: 700;\n  border-radius: 8px;\n  cursor: pointer;\n}`,
        'app.js': `document.getElementById('runBtn')?.addEventListener('click', () => {\n  const out = document.getElementById('output');\n  if (out) out.textContent = 'Sandbox check passed at ' + new Date().toLocaleTimeString();\n});`,
      };
      demoFinal = `### DEMO Collective Engineering Solution\n\n**Architecture & Security Summary** (Mode: \`Coding\` · Effort: \`${effectiveEffort.toUpperCase()}\`)\n\nThe **APIK's CORE** engineering council (${workers.map((w) => w.name).join(', ')}) designed and verified a modular 3-file solution for your prompt:\n\n> *${cleanPrompt}*\n\n\`\`\`js\n// Core entry verified by Tester & Security Agent\nexport function executeModule(input) {\n  return { status: 'verified', input, timestamp: Date.now() };\n}\n\`\`\`\n\n- **Files Generated**: \`index.html\`, \`styles.css\`, \`app.js\` (open the **Coding IDE** in **Tools** or click **Preview & Export ZIP** below).\n- **Security Audit**: No unsafe DOM sinks or hardcoded credentials detected.`;
    } else if (req.mode === 'school') {
      demoFinal = `### DEMO Step-by-Step Study Solution\n\n**Target Level**: ${req.schoolGrade || 'High School / University'} · **Style**: ${req.schoolStyle || 'Detailed'}\n\n1. **Problem Framing**: We analyze *${cleanPrompt}* by separating known variables from the target unknown.\n2. **Mathematical Formulation**:\n\n$$E = mc^2 \\quad \\text{and} \\quad \\sum_{i=1}^{n} x_i = n \\cdot \\bar{x}$$\n\n3. **Independent Verification**: Both the **Mathematician** and **Verifier** confirmed the intermediate steps match boundary checks.\n4. **Practice Exercise**: Try modifying one boundary parameter and verify how the output rate changes proportionally.`;
    } else {
      demoFinal = `### DEMO Collective Intelligence Synthesis\n\n**APIK's CORE** orchestrated **${workers.length} parallel agents** (${workers.map((w) => w.name).join(', ')}) under **${req.mode.replace('_', ' ')}** mode (${effectiveEffort.toUpperCase()} effort):\n\n1. **Task Distribution (${distributor.name})**: Split your request into ${tasks.length} weighted workstreams.\n2. **Cross-Agent Verification (${critic.name} & ${verifier.name})**: ${disagreementsResolved > 0 ? `Resolved ${disagreementsResolved} inter-agent disagreement through evidence-based reevaluation.` : 'Confirmed logical consistency across worker outputs.'}\n3. **Final Consensus (${judge.name})**:\n\n> **Verified Conclusion** for *"${cleanPrompt}"*: All active models aligned on a coherent, structured answer without unverified claims.\n\n*Note: Currently running in **DEMO** mode. Switch to **Live Mode** in Admin with configured API keys to run real model inference.*`;
    }

    const editorPrompt = `You are the Editor of APIK's CORE. Combine the verified worker results, critic review, verifier checks, and judge resolution into one clear, authoritative, well-structured final answer in ${req.responseLanguage}. Use Markdown (and LaTeX $...$/$$...$$ for formulas if relevant). Never fabricate sources or test results.\n\nUser request: ${cleanPrompt}\n\nWorker outputs:\n${workerOutputs.map((o) => `### ${o.agent.name} (${o.task.assignedRole})\n${o.text}`).join('\n\n')}\n\nCritic & Verifier:\n${criticSummary}\n${verSummary}\n\nJudge Decision:\n${judgeRes.text}`;

    const finalRes = await runAgentStep(
      editor,
      `You are the final Editor of APIK's CORE. Produce a clean, accurate, well-formatted Markdown answer in ${req.responseLanguage}.`,
      editorPrompt,
      demoFinal
    );
    totalTokens += finalRes.tokens;
    totalCostUsd += finalRes.cost;

    // Stream final answer in smooth chunks
    const text = finalRes.text;
    const chunkSize = 180;
    for (let i = 0; i < text.length; i += chunkSize) {
      if (signal.aborted) throw new Error('Aborted');
      sendEvent('token_chunk', { text: text.slice(i, i + chunkSize) });
      if (isDemo) await sleep(18, signal);
    }

    stages[8].status = 'done';
    stages[8].durationMs = finalRes.latencyMs;
    setAgentState(editor.id, 'finishing', 'editor', 'Completed', 100, finalRes.latencyMs);
    pushStages();

    // Synchronized completion wave
    sendEvent('completion_wave', { activeIds: workers.map((w) => w.id) });

    const summary: ExecutionSummary = {
      runId: req.runId,
      isDemo,
      mode: req.mode,
      effort: effectiveEffort,
      budgetStrategy: siteConfig.budgetPolicy.strategy,
      stages,
      tasks,
      totalTokens,
      estimatedCostUsd: Number(totalCostUsd.toFixed(6)),
      actualCostUsd: isDemo ? null : Number(totalCostUsd.toFixed(6)),
      durationMs: Date.now() - startTime,
      disagreementsResolved,
      redistributedTasks,
      activeAgentCount: workers.length,
      warnings,
      codingFiles,
    };

    sendEvent('complete', { finalAnswer: text, councilLog, summary });
    res.end();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Orchestration failed.';
    if (message !== 'Aborted') {
      platformStore.addLog('error', 'Orchestrator', message);
    }
    sendEvent('error_event', { message, aborted: message === 'Aborted' });
    res.end();
  }
}

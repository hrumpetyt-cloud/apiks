import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { calculateRemainingQuotaPct, validateCustomEndpointUrl } from '../src/core/logic';
import type { AIProviderConfig, AgentRoleId, ProviderProtocol, TranslationPack } from '../src/types/apiks';
import { testProviderConnection } from './adapters';
import { runFreeOrchestration } from './freeOrchestration';
import { workspaceTask } from './workspaceAgent';
import { secretVault } from './secretVault';
import { platformStore } from './store';

// Sliding-window rate limiter per IP
const rateMap = new Map<string, number[]>();
function rateLimit(maxHits: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const hits = (rateMap.get(key) ?? []).filter((t) => now - t < windowMs);
    if (hits.length >= maxHits) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait before retrying.' });
      return;
    }
    hits.push(now);
    rateMap.set(key, hits);
    next();
  };
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!secretVault.verifyAdminSession(req.headers.authorization)) {
    res.status(401).json({ error: 'Administrator session required.' });
    return;
  }
  next();
}

function sanitizeProviderForClient(p: AIProviderConfig): AIProviderConfig {
  return {
    ...p,
    secretRef: p.secretRef.startsWith('env:') ? p.secretRef : 'vault:••••••••',
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Normalize Netlify Function prefix when invoked via /.netlify/functions/api/*
  app.use((req, _res, next) => {
    if (req.url.startsWith('/.netlify/functions/api')) {
      const stripped = req.url.slice('/.netlify/functions/api'.length);
      req.url = stripped.startsWith('/api') ? stripped : `/api${stripped.startsWith('/') ? stripped : `/${stripped}`}`;
    }
    next();
  });

  // Verify signed Firebase identity; default deny. No service-account key needed for signature verification.
  const firebaseAdmin = getApps()[0] ?? initializeApp({ projectId: 'auspicious-principle-0drm3' });
  app.use('/api', async (req, res, next) => {
    const route = req.path.toLowerCase();
    if (req.method === 'GET' && ['/health', '/bootstrap'].includes(route)) { next(); return; }
    const uid = process.env.APIKS_OWNER_UID?.trim();
    const token = req.get('X-Firebase-Auth');
    if (!uid || !token) { res.status(403).json({error:'Sign in with the configured Firebase owner account.'}); return; }
    try {
      const identity = await getAuth(firebaseAdmin).verifyIdToken(token);
      if (identity.uid !== uid || !identity.email_verified) throw new Error('Forbidden');
    } catch { res.status(403).json({error:'Firebase identity not authorized.'}); return; }
    if (route === '/admin/claim' || route.startsWith('/export-')) {
      res.status(403).json({error:'Unavailable in this deployment. Configure admin access in Netlify.'}); return;
    }
    if ((route === '/providers' || route.startsWith('/providers/')) && ['POST','PATCH','DELETE','PUT'].includes(req.method) && !(req.method === 'POST' && /^\/providers\/[^/]+\/test$/.test(route))) {
      res.status(403).json({error:'Provider keys, models and endpoints are fixed in the free deployment. Manage keys in Netlify.'}); return;
    }
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Public bootstrap (never includes raw API keys or admin passcodes)
  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      providers: platformStore.getProviders().map(sanitizeProviderForClient),
      roles: platformStore.getRoles(),
      siteConfig: platformStore.getPublishedSiteConfig(),
      languages: platformStore.getLanguages(),
      spendTotals: platformStore.getSpendTotals(),
    });
  });

  // Admin Auth Endpoints
  app.get('/api/admin/status', (req, res) => {
    res.json({
      configured: secretVault.isAdminConfigured(),
      authenticated: secretVault.verifyAdminSession(req.headers.authorization),
    });
  });

  app.post('/api/admin/claim', rateLimit(10, 60_000), (req, res) => {
    const { passcode } = req.body as { passcode?: string };
    if (!passcode || typeof passcode !== 'string') {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }
    const claimed = secretVault.claimInitialAdminPasscode(passcode);
    if (!claimed.ok) {
      res.status(409).json({ error: claimed.error });
      return;
    }
    const token = secretVault.createAdminSession();
    platformStore.addLog('info', 'Security', 'Initial administrator passcode claimed.');
    res.json({ token });
  });

  app.post('/api/admin/login', rateLimit(15, 60_000), (req, res) => {
    const { passcode } = req.body as { passcode?: string };
    if (!passcode || typeof passcode !== 'string') {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }
    if (!secretVault.verifyAdminPasscode(passcode)) {
      platformStore.addLog('warning', 'Security', 'Failed administrator login attempt.');
      res.status(403).json({ error: 'Invalid administrator access code.' });
      return;
    }
    const token = secretVault.createAdminSession();
    platformStore.addLog('info', 'Security', 'Administrator unlocked /admin panel.');
    res.json({ token });
  });

  app.post('/api/admin/logout', (req, res) => {
    secretVault.revokeAdminSession(req.headers.authorization);
    res.json({ ok: true });
  });

  // Protected Admin Dashboard Bundle
  app.get('/api/admin/data', requireAdmin, (_req, res) => {
    res.json({
      providers: platformStore.getProviders().map(sanitizeProviderForClient),
      roles: platformStore.getRoles(),
      publishedConfig: platformStore.getPublishedSiteConfig(),
      draftConfig: platformStore.getDraftSiteConfig(),
      backups: platformStore.getBackups(),
      logs: platformStore.getLogs(),
      languages: platformStore.getLanguages(),
      spendTotals: platformStore.getSpendTotals(),
    });
  });

  // Provider CRUD & Connection Testing
  app.post('/api/providers', requireAdmin, async (req, res) => {
    const body = req.body as {
      id?: string;
      name?: string;
      protocol?: ProviderProtocol;
      modelId?: string;
      endpoint?: string;
      apiKey?: string;
      roles?: AgentRoleId[];
      priority?: number;
      dailyRequestLimit?: number;
      rpmLimit?: number;
      tpmLimit?: number;
      monthlyBudgetUsd?: number;
      status?: 'enabled' | 'disabled' | 'offline';
      testConnection?: boolean;
    };

    if (!body.name || !body.protocol || !body.modelId) {
      res.status(400).json({ error: 'Name, protocol, and modelId are required.' });
      return;
    }

    const endpoint = body.endpoint?.trim() || '';
    if (endpoint) {
      const check = validateCustomEndpointUrl(endpoint);
      if (!check.valid) {
        res.status(400).json({ error: `Invalid endpoint URL: ${check.reason}` });
        return;
      }
    }

    const id = (body.id || body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 64);
    const secretRef =
      body.apiKey && body.apiKey.trim().length > 0
        ? secretVault.storeSecret(id, body.apiKey.trim())
        : `env:${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY`;

    const dailyLimit = Math.max(0, Number(body.dailyRequestLimit ?? 0));
    const hasSecret = secretVault.hasSecret(secretRef);
    const provider: AIProviderConfig = {
      id,
      name: body.name.trim().slice(0, 80),
      protocol: body.protocol,
      modelId: body.modelId.trim().slice(0, 128),
      endpoint,
      secretRef,
      hasSecret,
      roles: Array.isArray(body.roles) && body.roles.length > 0 ? body.roles : ['worker'],
      priority: Math.min(1000, Math.max(0, Number(body.priority ?? 85))),
      status: body.status ?? 'enabled',
      capabilities: {
        intelligence: 88,
        math: 85,
        programming: 86,
        research: 85,
        imageInput: body.protocol === 'gemini' || body.protocol === 'openai' || body.protocol === 'anthropic',
        fileInput: true,
        contextWindow: 128000,
        toolSupport: true,
        structuredOutput: true,
        speedScore: 85,
        costPer1kTokensUsd: 0.001,
        isFreeTier: false,
      },
      quota: {
        rpmUsed: 0,
        rpmLimit: Math.max(0, Number(body.rpmLimit ?? 0)),
        rpdUsed: 0,
        rpdLimit: dailyLimit,
        tpmUsed: 0,
        tpmLimit: Math.max(0, Number(body.tpmLimit ?? 0)),
        tpdUsed: 0,
        tpdLimit: dailyLimit > 0 ? dailyLimit * 1000 : 0,
        monthlySpentUsd: 0,
        monthlyBudgetUsd: Math.max(0, Number(body.monthlyBudgetUsd ?? 0)),
        remainingPct: !hasSecret ? 0 : dailyLimit > 0 ? 100 : null,
        quotaSource: dailyLimit > 0 ? 'local' : 'unknown',
        resetTimeIso: null,
      },
      stats: {
        successfulTasks: 0,
        failedTasks: 0,
        avgResponseTimeMs: 2200,
        verifiedCorrectCount: 0,
        totalTokens: 0,
        totalEstimatedCostUsd: 0,
        totalActualCostUsd: null,
        disagreementCount: 0,
      },
    };

    platformStore.upsertProvider(provider);
    platformStore.addLog('info', 'Providers', `Registered provider ${provider.name} (${provider.modelId}).`);

    let connectionTest = null;
    if (body.testConnection && provider.hasSecret) {
      connectionTest = await testProviderConnection(provider);
    }

    res.status(201).json({
      provider: sanitizeProviderForClient(provider),
      connectionTest,
    });
  });

  app.patch('/api/providers/:id', requireAdmin, (req, res) => {
    const existing = platformStore.getProviderById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    const patch = req.body as Partial<AIProviderConfig> & {
      apiKey?: string;
      simulateRemainingPct?: number;
    };

    if (patch.endpoint) {
      const check = validateCustomEndpointUrl(patch.endpoint);
      if (!check.valid) {
        res.status(400).json({ error: `Blocked endpoint: ${check.reason}` });
        return;
      }
    }

    let secretRef = existing.secretRef;
    if (patch.apiKey && patch.apiKey.trim().length > 0) {
      secretRef = secretVault.rotateSecret(existing.secretRef, existing.id, patch.apiKey.trim());
      platformStore.addLog('info', 'Security', `Rotated API key for ${existing.name}.`);
    }

    const updated: AIProviderConfig = {
      ...existing,
      name: patch.name ?? existing.name,
      protocol: patch.protocol ?? existing.protocol,
      modelId: patch.modelId ?? existing.modelId,
      endpoint: patch.endpoint ?? existing.endpoint,
      roles: patch.roles ?? existing.roles,
      priority: patch.priority ?? existing.priority,
      status: patch.status ?? existing.status,
      fallbackProviderId: patch.fallbackProviderId ?? existing.fallbackProviderId,
      capabilities: patch.capabilities ? { ...existing.capabilities, ...patch.capabilities } : existing.capabilities,
      quota: patch.quota ? { ...existing.quota, ...patch.quota } : { ...existing.quota },
      secretRef,
    };

    if (typeof patch.simulateRemainingPct === 'number') {
      const pct = Math.max(0, Math.min(100, Math.round(patch.simulateRemainingPct)));
      updated.quota.remainingPct = pct;
      updated.quota.rpdUsed = Math.round(updated.quota.rpdLimit * (1 - pct / 100));
      updated.status = pct === 0 ? 'offline' : 'enabled';
    } else if (patch.quota || patch.status) {
      if (updated.status === 'offline') {
        updated.quota.remainingPct = 0;
      } else if (updated.quota.remainingPct === 0 && updated.status === 'enabled') {
        updated.quota.rpdUsed = 0;
        updated.quota.monthlySpentUsd = 0;
        updated.quota.remainingPct = calculateRemainingQuotaPct(updated) ?? 100;
      } else {
        updated.quota.remainingPct = calculateRemainingQuotaPct(updated);
      }
    }

    platformStore.upsertProvider(updated);
    res.json({ provider: sanitizeProviderForClient(updated) });
  });

  app.delete('/api/providers/:id', requireAdmin, (req, res) => {
    const removed = platformStore.deleteProvider(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    platformStore.addLog('info', 'Providers', `Deleted provider ${req.params.id}.`);
    res.json({ ok: true });
  });

  app.post('/api/providers/:id/test', requireAdmin, async (req, res) => {
    const provider = platformStore.getProviderById(req.params.id);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    const result = await testProviderConnection(provider);
    platformStore.addLog(
      result.ok ? 'info' : 'warning',
      provider.name,
      `Connection test: ${result.message}`
    );
    res.json(result);
  });

  // Role Drag & Drop Assignment
  app.post('/api/roles/assign', requireAdmin, (req, res) => {
    const { providerId, roleId, assigned } = req.body as {
      providerId?: string;
      roleId?: AgentRoleId;
      assigned?: boolean;
    };
    if (!providerId || !roleId || typeof assigned !== 'boolean') {
      res.status(400).json({ error: 'providerId, roleId, and assigned are required.' });
      return;
    }
    platformStore.assignProviderRole(providerId, roleId, assigned);
    res.json({ providers: platformStore.getProviders().map(sanitizeProviderForClient) });
  });

  // Website Editor & Config
  app.put('/api/site-config/draft', requireAdmin, (req, res) => {
    const draft = platformStore.saveDraftSiteConfig(req.body);
    res.json({ draftConfig: draft });
  });

  app.post('/api/site-config/publish', requireAdmin, (_req, res) => {
    const published = platformStore.publishDraftSiteConfig('admin');
    platformStore.addLog('info', 'SiteEditor', `Published site configuration v${published.version}.`);
    res.json({
      publishedConfig: published,
      backups: platformStore.getBackups(),
    });
  });

  app.post('/api/site-config/backup', requireAdmin, (req, res) => {
    const { label } = req.body as { label?: string };
    const backup = platformStore.createBackup(label?.trim() || 'Manual backup', 'admin');
    res.json({ backup, backups: platformStore.getBackups() });
  });

  app.post('/api/site-config/restore/:backupId', requireAdmin, (req, res) => {
    const restored = platformStore.restoreBackup(req.params.backupId);
    if (!restored) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    platformStore.addLog('info', 'Backups', `Restored configuration from backup ${req.params.backupId}.`);
    res.json({
      publishedConfig: restored,
      draftConfig: platformStore.getDraftSiteConfig(),
    });
  });

  // Languages
  app.post('/api/languages', requireAdmin, (req, res) => {
    const pack = req.body as TranslationPack;
    if (!pack.code || !pack.name || !pack.entries) {
      res.status(400).json({ error: 'code, name, and entries are required.' });
      return;
    }
    platformStore.upsertLanguage(pack);
    res.json({ languages: platformStore.getLanguages() });
  });

  // Authenticated, bounded workspace tasks. Global Firebase owner middleware applies.
  app.post('/api/workspace/task', rateLimit(12, 60_000), workspaceTask);

  // Multi-Agent Orchestration SSE
  app.post('/api/orchestrate', rateLimit(40, 60_000), async (req, res) => {
    const { runId, prompt, mode, effort, responseLanguage, schoolGrade, schoolStyle, attachments, roleOverrides, reviewDraft, priorAgentIds, skipProviderIds } =
      req.body as {
        runId?: string;
        roleOverrides?: unknown;
        reviewDraft?: unknown;
        priorAgentIds?: unknown;
        skipProviderIds?: unknown;
        prompt?: string;
        mode?: 'web_work' | 'school' | 'max_correctness' | 'coding';
        effort?: 'instant' | 'low' | 'medium' | 'high' | 'maximum' | 'auto';
        responseLanguage?: string;
        schoolGrade?: string;
        schoolStyle?: 'short' | 'detailed';
        attachments?: Array<{ name: string; mimeType: string; textContent?: string }>;
      };

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const effectiveRunId = runId || `run-${Date.now()}`;
    const controller = platformStore.registerRunController(effectiveRunId);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
      platformStore.clearRunController(effectiveRunId);
    });

    await runFreeOrchestration(
      {
        runId: effectiveRunId,
        prompt,
        mode: mode || 'web_work',
        effort: effort || 'auto',
        responseLanguage: responseLanguage || 'English',
        schoolGrade,
        schoolStyle,
        attachments,
        roleOverrides,
        reviewDraft,
        priorAgentIds,
        skipProviderIds,
      },
      res,
      controller.signal
    );

    platformStore.clearRunController(effectiveRunId);
  });

  app.post('/api/orchestrate/stop/:runId', (req, res) => {
    const stopped = platformStore.stopRun(req.params.runId);
    res.json({ stopped });
  });

  // Export Complete Platform Project ZIP (Full-Stack + Netlify Functions + Firebase)
  app.get('/api/export-project.zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const root = process.cwd();
      const includeDirs = ['src', 'server', 'netlify'];
      const includeRootFiles = [
        'package.json',
        'tsconfig.json',
        'vite.config.ts',
        'index.html',
        'metadata.json',
        'server.ts',
        'netlify.toml',
        'eslint.config.js',
        'firebase-applet-config.json',
        'firebase-blueprint.json',
        'firestore.rules',
        'firestore.rules.test.ts',
        'security_spec.md',
        '.env.example',
        'README.md',
      ];

      for (const file of includeRootFiles) {
        const full = path.join(root, file);
        if (fs.existsSync(full)) {
          zip.file(file, fs.readFileSync(full));
        }
      }

      const redirectsPath = path.join(root, 'public', '_redirects');
      if (fs.existsSync(redirectsPath)) {
        zip.file('public/_redirects', fs.readFileSync(redirectsPath));
      }

      const walk = (dir: string) => {
        const abs = path.join(root, dir);
        if (!fs.existsSync(abs)) return;
        for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
          const rel = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(rel);
          else zip.file(rel, fs.readFileSync(path.join(root, rel)));
        }
      };
      includeDirs.forEach(walk);

      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="apiks-platform-netlify.zip"');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'ZIP export failed.' });
    }
  });

  // Export Ready-to-Drop Netlify Static Build (dist/) ZIP
  app.get('/api/export-netlify-dist.zip', async (_req, res) => {
    try {
      const distDir = path.join(process.cwd(), 'dist');
      if (!fs.existsSync(distDir)) {
        res.status(404).json({ error: 'Production build not found. Run npm run build first.' });
        return;
      }
      const zip = new JSZip();
      const walkDist = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const abs = path.join(dir, entry.name);
          const rel = path.relative(distDir, abs).replace(/\\/g, '/');
          if (rel.startsWith('assets/aistudio')) continue;
          if (entry.isDirectory()) walkDist(abs);
          else zip.file(rel, fs.readFileSync(abs));
        }
      };
      walkDist(distDir);

      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="apiks-netlify-drop-dist.zip"');
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Netlify dist ZIP export failed.' });
    }
  });

  return app;
}

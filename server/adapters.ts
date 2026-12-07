import { GoogleGenAI } from '@google/genai';
import type { AIProviderConfig } from '../src/types/apiks';
import { validateCustomEndpointUrl } from '../src/core/logic';
import { secretVault } from './secretVault';

export interface AdapterCallInput {
  provider: AIProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
}

export interface AdapterCallResult {
  text: string;
  tokensUsed: number;
  latencyMs: number;
  estimatedCostUsd: number;
}

const GEMINI_4_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

async function withBackoff<T>(fn: () => Promise<T>, retries = 2, signal?: AbortSignal): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) {
      throw new Error('Request aborted by user.');
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const delayMs = 400 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function callProviderAdapter(input: AdapterCallInput): Promise<AdapterCallResult> {
  const { provider, systemPrompt, userPrompt, signal } = input;
  const apiKey = secretVault.getSecret(provider.secretRef);
  if (!apiKey) {
    throw new Error(`No API key configured on server for ${provider.name} (${provider.secretRef}).`);
  }

  const start = Date.now();

  if (provider.protocol === 'gemini') {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const model = provider.modelId || 'gemini-2.5-flash-lite';
    const response = await withBackoff(
      () =>
        ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction: systemPrompt,
            maxOutputTokens: 1024,
            ...(GEMINI_4_MODELS.has(model) ? {} : {}),
          },
        }),
      0,
      signal
    ).catch(() => { throw new Error('Gemini request failed; check model availability, quota, and API key in the provider dashboard.'); });
    const text = response.text ?? '';
    const latencyMs = Date.now() - start;
    const approxTokens = Math.max(20, Math.round((userPrompt.length + text.length) / 4));
    const estimatedCostUsd = (approxTokens / 1000) * provider.capabilities.costPer1kTokensUsd;
    return { text, tokensUsed: approxTokens, latencyMs, estimatedCostUsd };
  }

  // Validate endpoint against SSRF before any external fetch
  const endpointCheck = validateCustomEndpointUrl(provider.endpoint);
  if (!endpointCheck.valid) {
    throw new Error(`Blocked unsafe endpoint for ${provider.name}: ${endpointCheck.reason}`);
  }

  if (provider.protocol === 'anthropic') {
    const res = await withBackoff(async () => {
      const resp = await fetch(provider.endpoint || 'https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: provider.modelId,
          max_tokens: 1536,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
        signal,
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw new Error(`Anthropic HTTP ${resp.status}: ${'Provider rejected request (see provider dashboard)' }`);
      }
      return resp.json() as Promise<{
        content?: Array<{ text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      }>;
    }, 1, signal);

    const text = res.content?.map((c) => c.text ?? '').join('') ?? '';
    const tokensUsed =
      (res.usage?.input_tokens ?? 0) + (res.usage?.output_tokens ?? 0) ||
      Math.max(20, Math.round((userPrompt.length + text.length) / 4));
    const latencyMs = Date.now() - start;
    return {
      text,
      tokensUsed,
      latencyMs,
      estimatedCostUsd: (tokensUsed / 1000) * provider.capabilities.costPer1kTokensUsd,
    };
  }

  if (provider.protocol === 'cohere') {
    const res = await withBackoff(async () => {
      const resp = await fetch(provider.endpoint || 'https://api.cohere.com/v2/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: provider.modelId,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal,
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw new Error(`Cohere HTTP ${resp.status}: ${'Provider rejected request (see provider dashboard)' }`);
      }
      return resp.json() as Promise<{ message?: { content?: Array<{ text?: string }> } }>;
    }, 1, signal);

    const text = res.message?.content?.map((c) => c.text ?? '').join('') ?? '';
    const tokensUsed = Math.max(20, Math.round((userPrompt.length + text.length) / 4));
    return {
      text,
      tokensUsed,
      latencyMs: Date.now() - start,
      estimatedCostUsd: (tokensUsed / 1000) * provider.capabilities.costPer1kTokensUsd,
    };
  }

  // OpenAI, Groq, DeepSeek, Mistral, OpenRouter, xAI, Custom OpenAI-compatible
  const res = await withBackoff(async () => {
    const resp = await fetch(provider.endpoint, {
      redirect: 'error',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: provider.modelId,
        max_tokens: 1024,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal,
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`${provider.name} HTTP ${resp.status}: ${'Provider rejected request (see provider dashboard)' }`);
    }
    return resp.json() as Promise<{
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    }>;
  }, 0, signal);

  const text = res.choices?.[0]?.message?.content ?? '';
  const tokensUsed =
    res.usage?.total_tokens ?? Math.max(20, Math.round((userPrompt.length + text.length) / 4));
  const latencyMs = Date.now() - start;
  return {
    text,
    tokensUsed,
    latencyMs,
    estimatedCostUsd: (tokensUsed / 1000) * provider.capabilities.costPer1kTokensUsd,
  };
}

export async function testProviderConnection(provider: AIProviderConfig): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
  sampleReply?: string;
}> {
  const start = Date.now();
  try {
    const result = await callProviderAdapter({
      provider,
      systemPrompt: 'Respond with a single word: OK.',
      userPrompt: 'Connection health check.',
    });
    return {
      ok: true,
      latencyMs: result.latencyMs,
      message: `Connected to ${provider.modelId} (${result.latencyMs}ms)`,
      sampleReply: result.text.slice(0, 80),
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : 'Connection failed.',
    };
  }
}

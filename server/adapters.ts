import type { AIProviderConfig } from '../src/types/apiks';
import { validateCustomEndpointUrl } from '../src/core/logic';
import { secretVault } from './secretVault';

export interface AdapterCallInput {
  provider: AIProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
  maxOutputTokens?: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
}

export interface AdapterCallResult {
  text: string;
  tokensUsed: number;
  latencyMs: number;
  estimatedCostUsd: number;
  actualCostUsd?: number | null;
  tokensReported?: boolean;
  inputTokens?: number;
  outputTokens?: number;
  modelUsed?: string;
}

export class ProviderHttpError extends Error {
  status: number;
  retryAfterMs?: number;
  constructor(provider: string, response: Response) {
    super(provider + ' HTTP ' + response.status);
    this.status = response.status;
    const value = response.headers.get('retry-after');
    if (value) {
      const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value)*1000 : Date.parse(value)-Date.now();
      if(Number.isFinite(ms)) this.retryAfterMs = Math.max(0,ms);
    }
  }
}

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
  const maxTokens = Math.max(128, Math.min(8192, Math.floor(input.maxOutputTokens ?? 1024)));
  const reasoning = input.reasoningEffort ?? 'low';

  if (provider.protocol === 'gemini') {
    const model = provider.modelId || 'gemini-3.5-flash-lite';
    if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new Error('Invalid Gemini model ID');
    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, ...(model.startsWith('gemini-2.5-flash') && reasoning === 'low' ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
      }),
      signal,
    });
    if (!resp.ok) throw new ProviderHttpError('Gemini', resp);
    const result = await resp.json() as { candidates?: Array<{ content?: { parts?: Array<{text?:string;thought?:boolean}> } }>; usageMetadata?: {totalTokenCount?:number;promptTokenCount?:number;candidatesTokenCount?:number;thoughtsTokenCount?:number} };
    const text = result.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('') || '';
    const usage = result.usageMetadata;
    const tokensReported = typeof usage?.totalTokenCount === 'number';
    const tokensUsed = usage?.totalTokenCount ?? Math.ceil((systemPrompt.length + userPrompt.length + text.length) / 4);
    return { text, tokensUsed, tokensReported, inputTokens:usage?.promptTokenCount, outputTokens:usage?.candidatesTokenCount, modelUsed:model, actualCostUsd:null, latencyMs: Date.now() - start, estimatedCostUsd: (tokensUsed / 1000) * provider.capabilities.costPer1kTokensUsd };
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
        ...(provider.protocol === 'groq' ? {max_completion_tokens:maxTokens} : {max_tokens:maxTokens}),
        ...(provider.protocol === 'groq' && provider.modelId.startsWith('openai/gpt-oss-') ? { reasoning_effort: reasoning } : {}),
        ...(provider.protocol === 'openrouter' ? {usage:{include:true}} : {}),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal,
    });
    if (!resp.ok) {
      throw new ProviderHttpError(provider.name, resp);
    }
    return resp.json() as Promise<{
      choices?: Array<{ message?: { content?: string } }>;
      model?: string;
      usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number; cost?: number };
    }>;
  }, 0, signal);

  const text = res.choices?.[0]?.message?.content ?? '';
  const tokensReported = typeof res.usage?.total_tokens === 'number';
  const tokensUsed = res.usage?.total_tokens ?? Math.ceil((systemPrompt.length + userPrompt.length + text.length) / 4);
  const latencyMs = Date.now() - start;
  const actualCostUsd = provider.protocol === 'openrouter' && typeof res.usage?.cost === 'number' && Number.isFinite(res.usage.cost) ? res.usage.cost : null;
  return {text,tokensUsed,tokensReported,inputTokens:res.usage?.prompt_tokens,outputTokens:res.usage?.completion_tokens,modelUsed:res.model || provider.modelId,actualCostUsd,latencyMs,estimatedCostUsd:actualCostUsd ?? (tokensUsed/1000)*provider.capabilities.costPer1kTokensUsd};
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

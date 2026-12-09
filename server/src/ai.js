import { config } from './config.js';

export class AIError extends Error {
  constructor(message, { status = 0, userMessage, retryDelayMs = 3000 } = {}) {
    super(message);
    this.name = 'AIError';
    this.status = status;
    this.userMessage = userMessage || message;
    this.retryDelayMs = retryDelayMs;
  }
}

export function aiConfigured() {
  return Boolean(config.ai.apiKey);
}

/**
 * Calls any OpenAI-compatible /chat/completions endpoint (Groq, Gemini, OpenRouter, OpenAI...).
 */
export async function chatCompletion(messages, { temperature = 0.9, maxTokens = 400 } = {}) {
  if (!config.ai.apiKey) {
    throw new AIError('AI_API_KEY missing', {
      userMessage: 'AI is not configured: set AI_API_KEY in server/.env and restart the server.',
      retryDelayMs: 10000,
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.ai.timeoutMs);

  try {
    const res = await fetch(`${config.ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.ai.apiKey}`,
      },
      body: JSON.stringify({
        model: config.ai.model,
        messages,
        temperature,
        max_tokens: maxTokens,
        ...config.ai.extraBody,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = (await res.text().catch(() => '')).slice(0, 300);
      if (res.status === 401 || res.status === 403) {
        throw new AIError(`AI auth error ${res.status}: ${body}`, {
          status: res.status,
          userMessage: 'The AI API key was rejected. Check AI_API_KEY in server/.env.',
          retryDelayMs: 10000,
        });
      }
      if (res.status === 429) {
        throw new AIError(`AI rate limited: ${body}`, {
          status: 429,
          userMessage: 'AI free-tier rate limit reached - retrying in a few seconds…',
          retryDelayMs: 8000,
        });
      }
      if (res.status === 404 || res.status === 400) {
        throw new AIError(`AI request error ${res.status}: ${body}`, {
          status: res.status,
          userMessage: `AI request failed (${res.status}). Check AI_MODEL / AI_BASE_URL in server/.env.`,
          retryDelayMs: 10000,
        });
      }
      throw new AIError(`AI server error ${res.status}: ${body}`, {
        status: res.status,
        userMessage: `AI service error (${res.status}) - retrying…`,
      });
    }

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text || !String(text).trim()) {
      throw new AIError('AI returned empty content', { userMessage: 'AI gave an empty reply - retrying…' });
    }
    return String(text);
  } catch (err) {
    if (err instanceof AIError) throw err;
    if (err.name === 'AbortError') {
      throw new AIError('AI timeout', { userMessage: 'AI took too long to answer - retrying…' });
    }
    throw new AIError(`AI network error: ${err.message}`, {
      userMessage: 'Could not reach the AI service (network problem) - retrying…',
    });
  } finally {
    clearTimeout(timer);
  }
}

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseJson(value, name) {
  if (!value || !value.trim()) return {};
  try {
    return JSON.parse(value);
  } catch {
    console.warn(`[config] ${name} is not valid JSON - ignoring it.`);
    return {};
  }
}

export const config = {
  port: Number(process.env.PORT || 3001),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  ai: {
    baseUrl: (process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, ''),
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'openai/gpt-oss-120b',
    timeoutMs: Number(process.env.AI_TIMEOUT_MS || 20000),
    extraBody: parseJson(process.env.AI_EXTRA_BODY, 'AI_EXTRA_BODY'),
  },
  turnGapMs: Number(process.env.TURN_GAP_MS || 2500),
  db: {
    enabled: process.env.DB_ENABLED === 'true',
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'voiceduo',
  },
  clientDist: path.resolve(__dirname, '../../client/dist'),
};

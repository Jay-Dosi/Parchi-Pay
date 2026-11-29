import { resolve } from 'node:path';

export interface ServerConfig {
  port: number;
  dataDir: string;
  tursoDatabaseUrl: string;
  tursoAuthToken: string;
  isVercel: boolean;
  isServerless: boolean;
  logLevel: string;
  publicBaseUrl: string;
  demoRoutesEnabled: boolean;
  llmAssistEnabled: boolean;
  anthropicApiKey: string;
  llmModel: string;
  llmTimeoutMs: number;
  webDistDir?: string;
}

const PLACEHOLDER_KEY_RE = /placeholder|your[-_ ]?key|xxxx|changeme/i;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const isVercel = Boolean(env.VERCEL);
  const defaultBase = env.VERCEL_URL
    ? `https://${env.VERCEL_URL}`
    : env.RENDER_EXTERNAL_URL || 'http://localhost:8080';

  return {
    port: Number(env.PORT || 8080),
    dataDir: resolve(env.DATA_DIR || (isVercel ? '/tmp/parchi-data' : './data')),
    tursoDatabaseUrl: env.TURSO_DATABASE_URL || env.LIBSQL_URL || '',
    tursoAuthToken: env.TURSO_AUTH_TOKEN || env.LIBSQL_AUTH_TOKEN || '',
    isVercel,
    isServerless: false,
    logLevel: env.LOG_LEVEL || 'info',
    publicBaseUrl: env.PUBLIC_BASE_URL || defaultBase,
    demoRoutesEnabled: (env.DEMO_ROUTES_ENABLED ?? 'true').toLowerCase() === 'true',
    llmAssistEnabled: (env.LLM_ASSIST_ENABLED ?? 'false').toLowerCase() === 'true',
    anthropicApiKey: env.ANTHROPIC_API_KEY || '',
    llmModel: env.LLM_MODEL || 'claude-haiku-5-5',
    llmTimeoutMs: Number(env.LLM_TIMEOUT_MS || 4000),
  };
}

export function isLlmConfigured(cfg: ServerConfig): boolean {
  if (!cfg.llmAssistEnabled) return false;
  const key = cfg.anthropicApiKey.trim();
  if (!key) return false;
  if (PLACEHOLDER_KEY_RE.test(key)) return false;
  return true;
}

export function getIstDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatSlipDateCode(mandiDate: string): string {
  const [y, m, d] = mandiDate.split('-');
  return `${(y ?? '').slice(-2)}${m ?? '01'}${d ?? '01'}`;
}

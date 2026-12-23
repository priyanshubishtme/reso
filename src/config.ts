import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { MailSourceName, SearchProviderName } from "./types.ts";

export interface TelegramSettings {
  botToken: string;
  chatId: string;
}

export interface GmailSettings {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export interface AppConfig {
  cwd: string;
  dataDir: string;
  runsDir: string;
  reportsDir: string;
  source: MailSourceName;
  searchProvider: SearchProviderName;
  digestHour: number;
  baselineMinutes: number | null;
  modelSpec: string | null;
  dryRunTelegram: boolean;
  telegram: TelegramSettings | null;
  gmail: GmailSettings | null;
  tavilyApiKey: string | null;
  hangAgent: string | null;
  now: () => Date;
}

export type ConfigOverrides = Partial<Omit<AppConfig, "now">> & { now?: () => Date };

const DEFAULT_CONFIG: Omit<AppConfig, "cwd" | "dataDir" | "runsDir" | "reportsDir" | "now"> = {
  source: "fake",
  searchProvider: "fixture",
  digestHour: 8,
  baselineMinutes: null,
  modelSpec: null,
  dryRunTelegram: false,
  telegram: null,
  gmail: null,
  tavilyApiKey: null,
  hangAgent: null
};

function optional(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseSource(value: string | undefined): MailSourceName {
  return value === "gmail" ? "gmail" : "fake";
}

function parseSearchProvider(
  value: string | undefined,
  source: MailSourceName,
  tavilyApiKey: string | null
): SearchProviderName {
  if (value === "fixture" || value === "ddg" || value === "tavily") return value;
  if (source === "gmail") return tavilyApiKey === null ? "ddg" : "tavily";
  return "fixture";
}

export function loadDotEnv(cwd: string = process.cwd()): void {
  const envPath = resolve(cwd, ".env");
  if (!existsSync(envPath)) return;
  try {
    process.loadEnvFile(envPath);
  } catch {
    // A malformed .env must not stop the app; required values stay unset.
  }
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: ConfigOverrides = {}
): AppConfig {
  const cwd = overrides.cwd ?? process.cwd();
  const source = overrides.source ?? parseSource(optional(env.MAIL_SOURCE) ?? undefined);
  const tavilyApiKey = overrides.tavilyApiKey ?? optional(env.TAVILY_API_KEY);

  const botToken = optional(env.TELEGRAM_BOT_TOKEN);
  const chatId = optional(env.TELEGRAM_CHAT_ID);
  const telegram = overrides.telegram ?? (botToken !== null && chatId !== null ? { botToken, chatId } : null);

  const clientId = optional(env.GMAIL_CLIENT_ID);
  const clientSecret = optional(env.GMAIL_CLIENT_SECRET);
  const refreshToken = optional(env.GMAIL_REFRESH_TOKEN);
  const gmail =
    overrides.gmail ??
    (clientId !== null && clientSecret !== null && refreshToken !== null
      ? { clientId, clientSecret, refreshToken }
      : null);

  const baselineRaw = optional(env.BASELINE_MINUTES_PER_DAY);
  const baselineMinutes =
    overrides.baselineMinutes ?? (baselineRaw === null ? null : parseNumber(baselineRaw, Number.NaN));

  const base: AppConfig = {
    ...DEFAULT_CONFIG,
    cwd,
    dataDir: overrides.dataDir ?? resolve(cwd, optional(env.DATA_DIR) ?? "data"),
    runsDir: overrides.runsDir ?? resolve(cwd, optional(env.RUNS_DIR) ?? "runs"),
    reportsDir: overrides.reportsDir ?? resolve(cwd, optional(env.REPORTS_DIR) ?? "reports"),
    source,
    searchProvider: overrides.searchProvider ?? parseSearchProvider(env.SEARCH_PROVIDER, source, tavilyApiKey),
    digestHour: overrides.digestHour ?? parseNumber(env.DIGEST_HOUR, DEFAULT_CONFIG.digestHour),
    baselineMinutes: baselineMinutes === null || Number.isNaN(baselineMinutes) ? null : baselineMinutes,
    modelSpec: overrides.modelSpec ?? optional(env.OMEGA_MODEL),
    dryRunTelegram: overrides.dryRunTelegram ?? false,
    telegram,
    gmail,
    tavilyApiKey,
    hangAgent: overrides.hangAgent ?? optional(env.DEMO_HANG_AGENT),
    now: overrides.now ?? (() => new Date())
  };
  return base;
}

export function ensureDirs(config: AppConfig): void {
  for (const dir of [config.dataDir, config.runsDir, config.reportsDir]) {
    mkdirSync(dir, { recursive: true });
  }
}

export function resetDirsForRun(config: AppConfig, extras: string[] = []): void {
  // Tests point dataDir and runsDir at temporary folders; directories are created on demand.
  ensureDirs(config);
  for (const extra of extras) mkdirSync(extra, { recursive: true });
}

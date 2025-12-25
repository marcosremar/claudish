// AUTO-GENERATED from shared/recommended-models.md
// DO NOT EDIT MANUALLY - Run 'bun run extract-models' to regenerate

import type { OpenRouterModel } from "./types.js";

export const DEFAULT_MODEL: OpenRouterModel = "x-ai/grok-code-fast-1";
export const DEFAULT_PORT_RANGE = { start: 3000, end: 9000 };

// Model metadata for validation and display
export const MODEL_INFO: Record<
  OpenRouterModel,
  { name: string; description: string; priority: number; provider: string }
> = {
  "x-ai/grok-code-fast-1": {
    name: "Grok Code Fast 1",
    description: "Grok Code Fast 1",
    priority: 1,
    provider: "xAI",
  },
  "minimax/minimax-m2": {
    name: "MiniMax M2",
    description: "MiniMax M2",
    priority: 2,
    provider: "MiniMax",
  },
  "google/gemini-2.5-flash": {
    name: "Gemini 2.5 Flash",
    description: "Gemini 2.5 Flash",
    priority: 3,
    provider: "Google",
  },
  "openai/gpt-5": {
    name: "GPT-5",
    description: "GPT-5",
    priority: 4,
    provider: "OpenAI",
  },
  "openai/gpt-5.1-codex": {
    name: "GPT-5.1 Codex",
    description: "GPT-5.1 Codex",
    priority: 5,
    provider: "OpenAI",
  },
  "qwen/qwen3-vl-235b-a22b-instruct": {
    name: "Qwen3 VL 235B",
    description: "Qwen3 VL 235B",
    priority: 6,
    provider: "Alibaba",
  },
  "openrouter/polaris-alpha": {
    name: "Polaris Alpha",
    description: "Polaris Alpha",
    priority: 7,
    provider: "OpenRouter",
  },
  "deepseek/deepseek-chat": {
    name: "DeepSeek Chat",
    description: "DeepSeek Chat",
    priority: 8,
    provider: "DeepSeek",
  },
  "deepseek/deepseek-reasoner": {
    name: "DeepSeek Reasoner",
    description: "DeepSeek Reasoner",
    priority: 9,
    provider: "DeepSeek",
  },
  "anthropic/claude-sonnet-4": {
    name: "Claude Sonnet 4",
    description: "Claude Sonnet 4",
    priority: 10,
    provider: "Anthropic",
  },
  "custom": {
    name: "Custom Model",
    description: "Enter any OpenRouter model ID manually",
    priority: 999,
    provider: "Custom",
  },
};

// Environment variable names
export const ENV = {
  OPENROUTER_API_KEY: "OPENROUTER_API_KEY",
  CLAUDISH_MODEL: "CLAUDISH_MODEL",
  CLAUDISH_PORT: "CLAUDISH_PORT",
  CLAUDISH_ACTIVE_MODEL_NAME: "CLAUDISH_ACTIVE_MODEL_NAME", // Set by claudish to show active model in status line
  ANTHROPIC_MODEL: "ANTHROPIC_MODEL", // Claude Code standard env var for model selection
  ANTHROPIC_SMALL_FAST_MODEL: "ANTHROPIC_SMALL_FAST_MODEL", // Claude Code standard env var for fast model
  // Claudish model mapping overrides (highest priority)
  CLAUDISH_MODEL_OPUS: "CLAUDISH_MODEL_OPUS",
  CLAUDISH_MODEL_SONNET: "CLAUDISH_MODEL_SONNET",
  CLAUDISH_MODEL_HAIKU: "CLAUDISH_MODEL_HAIKU",
  CLAUDISH_MODEL_SUBAGENT: "CLAUDISH_MODEL_SUBAGENT",
  // Claude Code standard model configuration (fallback if CLAUDISH_* not set)
  ANTHROPIC_DEFAULT_OPUS_MODEL: "ANTHROPIC_DEFAULT_OPUS_MODEL",
  ANTHROPIC_DEFAULT_SONNET_MODEL: "ANTHROPIC_DEFAULT_SONNET_MODEL",
  ANTHROPIC_DEFAULT_HAIKU_MODEL: "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  CLAUDE_CODE_SUBAGENT_MODEL: "CLAUDE_CODE_SUBAGENT_MODEL",
} as const;

// OpenRouter API Configuration
export const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_HEADERS = {
  "HTTP-Referer": "https://github.com/MadAppGang/claude-code",
  "X-Title": "Claudish - OpenRouter Proxy",
} as const;

/**
 * Smart Router - Roteamento inteligente baseado em LLM
 *
 * Este módulo usa um LLM pequeno/barato para analisar cada requisição
 * e decidir qual modelo é mais adequado para a tarefa.
 */

import { log } from "./logger.js";

// Tipos de tarefa que o router pode identificar
export type TaskType =
  | "simple"      // Leitura de arquivos, busca, listagem
  | "medium"      // Edição simples, refatoração pequena
  | "complex"     // Arquitetura, debugging complexo, código novo
  | "reasoning";  // Análise profunda, decisões arquiteturais

// Configuração de modelo por tipo de tarefa
export interface SmartRouterConfig {
  enabled: boolean;
  routerModel: string;           // Modelo usado para decidir (deve ser rápido/barato)
  routerApiKey?: string;         // API key para o router (OpenRouter)
  models: {
    simple: string;              // Ex: deepseek/deepseek-chat
    medium: string;              // Ex: x-ai/grok-3-mini
    complex: string;             // Ex: anthropic/claude-sonnet-4
    reasoning: string;           // Ex: deepseek/deepseek-reasoner
  };
  // Cache de decisões para requisições similares
  cacheEnabled: boolean;
  cacheTTL: number;              // TTL em segundos
}

// Cache simples em memória
const decisionCache = new Map<string, { taskType: TaskType; timestamp: number }>();

// Prompt para o LLM roteador classificar a tarefa
const CLASSIFICATION_PROMPT = `You are a task classifier for an AI coding assistant. Analyze the request and classify it into ONE category.

CATEGORIES:
- simple: File reading, searching, listing, grep, glob, basic questions about code
- medium: Small edits, simple refactoring, adding comments, fixing typos, small bug fixes
- complex: New feature implementation, architecture changes, complex debugging, multi-file changes
- reasoning: Deep analysis, architectural decisions, complex problem solving, code review

RULES:
1. If the request involves only reading/searching files (Read, Glob, Grep tools) → simple
2. If tools include Edit but changes are small/localized → medium
3. If creating new files or major changes → complex
4. If asking for analysis, recommendations, or decisions → reasoning

Respond with ONLY the category name (simple, medium, complex, or reasoning).`;

/**
 * Extrai informações relevantes da requisição para classificação
 */
function extractRequestInfo(body: any): string {
  const messages = body.messages || [];
  const tools = body.tools || [];

  // Pegar a última mensagem do usuário
  const lastUserMessage = messages
    .filter((m: any) => m.role === "user")
    .pop();

  const userContent = lastUserMessage?.content || "";

  // Identificar tools sendo usados
  const toolNames = tools.map((t: any) => t.name).join(", ");

  // Verificar se há tool_use na resposta anterior (indica continuação)
  const hasToolUse = messages.some((m: any) =>
    m.content?.some?.((c: any) => c.type === "tool_use" || c.type === "tool_result")
  );

  return `
User request: ${typeof userContent === "string" ? userContent.slice(0, 500) : JSON.stringify(userContent).slice(0, 500)}
Available tools: ${toolNames}
Has tool usage in context: ${hasToolUse}
`.trim();
}

/**
 * Gera uma chave de cache baseada no conteúdo da requisição
 */
function getCacheKey(body: any): string {
  const info = extractRequestInfo(body);
  // Hash simples da string
  let hash = 0;
  for (let i = 0; i < info.length; i++) {
    const char = info.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return hash.toString(36);
}

/**
 * Chama o LLM roteador para classificar a tarefa
 */
async function classifyWithLLM(
  requestInfo: string,
  config: SmartRouterConfig
): Promise<TaskType> {
  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${config.routerApiKey}`,
        "HTTP-Referer": "https://github.com/claudish-fork",
        "X-Title": "Claudish Smart Router"
      },
      body: JSON.stringify({
        model: config.routerModel,
        messages: [
          { role: "system", content: CLASSIFICATION_PROMPT },
          { role: "user", content: requestInfo }
        ],
        max_tokens: 20,
        temperature: 0
      })
    });

    if (!response.ok) {
      log(`[SmartRouter] Classification API error: ${response.status}`);
      return "medium"; // Fallback para medium
    }

    const data = await response.json() as any;
    const classification = data.choices?.[0]?.message?.content?.trim()?.toLowerCase();

    if (["simple", "medium", "complex", "reasoning"].includes(classification)) {
      return classification as TaskType;
    }

    log(`[SmartRouter] Invalid classification: ${classification}, using medium`);
    return "medium";

  } catch (error) {
    log(`[SmartRouter] Classification error: ${error}`);
    return "medium";
  }
}

/**
 * Classificação rápida baseada em heurísticas (sem chamar LLM)
 * Usada quando não quer overhead do LLM roteador
 */
function classifyWithHeuristics(body: any): TaskType {
  const messages = body.messages || [];
  const tools = body.tools || [];

  // Pegar a última mensagem do usuário
  const lastUserMessage = messages
    .filter((m: any) => m.role === "user")
    .pop();

  const content = typeof lastUserMessage?.content === "string"
    ? lastUserMessage.content.toLowerCase()
    : JSON.stringify(lastUserMessage?.content || "").toLowerCase();

  // Verificar tool_result na mensagem (continuação de tool use)
  const hasToolResult = messages.some((m: any) =>
    Array.isArray(m.content) && m.content.some((c: any) => c.type === "tool_result")
  );

  // Se é continuação de tool use, provavelmente é processamento simples
  if (hasToolResult) {
    return "simple";
  }

  // Keywords que indicam complexidade
  const complexKeywords = [
    "implement", "create", "build", "develop", "architect",
    "refactor entire", "redesign", "new feature", "add feature"
  ];

  const reasoningKeywords = [
    "analyze", "review", "evaluate", "compare", "recommend",
    "explain why", "best approach", "should i", "what do you think"
  ];

  const simpleKeywords = [
    "read", "show", "list", "find", "search", "grep", "what is",
    "where is", "cat", "display", "print"
  ];

  // Verificar keywords
  if (simpleKeywords.some(kw => content.includes(kw))) {
    return "simple";
  }

  if (reasoningKeywords.some(kw => content.includes(kw))) {
    return "reasoning";
  }

  if (complexKeywords.some(kw => content.includes(kw))) {
    return "complex";
  }

  // Default para medium
  return "medium";
}

/**
 * Decide qual modelo usar baseado na requisição
 */
export async function routeRequest(
  body: any,
  config: SmartRouterConfig
): Promise<{ model: string; taskType: TaskType; cached: boolean }> {

  if (!config.enabled) {
    return { model: config.models.medium, taskType: "medium", cached: false };
  }

  // Verificar cache
  if (config.cacheEnabled) {
    const cacheKey = getCacheKey(body);
    const cached = decisionCache.get(cacheKey);

    if (cached && (Date.now() - cached.timestamp) < config.cacheTTL * 1000) {
      log(`[SmartRouter] Cache hit: ${cached.taskType}`);
      return {
        model: config.models[cached.taskType],
        taskType: cached.taskType,
        cached: true
      };
    }
  }

  // Classificar a tarefa
  let taskType: TaskType;

  if (config.routerApiKey && config.routerModel) {
    // Usar LLM para classificação mais precisa
    const requestInfo = extractRequestInfo(body);
    taskType = await classifyWithLLM(requestInfo, config);
    log(`[SmartRouter] LLM classification: ${taskType}`);
  } else {
    // Usar heurísticas (mais rápido, sem custo)
    taskType = classifyWithHeuristics(body);
    log(`[SmartRouter] Heuristic classification: ${taskType}`);
  }

  // Atualizar cache
  if (config.cacheEnabled) {
    const cacheKey = getCacheKey(body);
    decisionCache.set(cacheKey, { taskType, timestamp: Date.now() });
  }

  const selectedModel = config.models[taskType];
  log(`[SmartRouter] Selected model: ${selectedModel} for task type: ${taskType}`);

  return { model: selectedModel, taskType, cached: false };
}

/**
 * Limpa o cache de decisões
 */
export function clearCache(): void {
  decisionCache.clear();
  log("[SmartRouter] Cache cleared");
}

/**
 * Retorna estatísticas do cache
 */
export function getCacheStats(): { size: number; entries: string[] } {
  return {
    size: decisionCache.size,
    entries: Array.from(decisionCache.keys())
  };
}

/**
 * Configuração padrão do Smart Router
 *
 * IMPORTANTE:
 * - Modelos com "/" são do OpenRouter e requerem OPENROUTER_API_KEY
 * - Modelos SEM "/" são nativos da Anthropic e usam sua conta Claude Max
 *
 * Configuração padrão para economizar Claude Max:
 * - Simple/Medium → Grok 4.1 Fast (OpenRouter, muito barato: $0.20/1M)
 * - Complex → Claude Sonnet (nativo, usa sua conta Max)
 * - Reasoning → Claude Opus (nativo, usa sua conta Max)
 */
export function getDefaultSmartRouterConfig(): SmartRouterConfig {
  return {
    enabled: true,
    routerModel: "deepseek/deepseek-chat-v3.1", // Modelo barato para classificação
    routerApiKey: process.env.OPENROUTER_API_KEY,
    models: {
      // Todos via OpenRouter para evitar problemas de autenticação
      // Grok 4.1 Fast - muito barato ($0.20/1M input, $0.50/1M output), 2M context
      simple: "x-ai/grok-4.1-fast",
      medium: "x-ai/grok-4.1-fast",
      // Grok 4 - mais capaz para tarefas complexas ($3/1M input, $15/1M output)
      complex: "x-ai/grok-4",
      // DeepSeek R1 para reasoning profundo
      reasoning: "deepseek/deepseek-r1-0528"
    },
    cacheEnabled: true,
    cacheTTL: 300 // 5 minutos
  };
}

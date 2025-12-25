import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { log, isLoggingEnabled } from "./logger.js";
import type { ProxyServer } from "./types.js";
import { NativeHandler } from "./handlers/native-handler.js";
import { OpenRouterHandler } from "./handlers/openrouter-handler.js";
import { LocalProviderHandler, type LocalProviderOptions } from "./handlers/local-provider-handler.js";
import type { ModelHandler } from "./handlers/types.js";
import { resolveProvider, parseUrlModel, createUrlProvider } from "./providers/provider-registry.js";
import { routeRequest, getDefaultSmartRouterConfig, type SmartRouterConfig, type TaskType } from "./smart-router.js";

export interface ProxyServerOptions {
  summarizeTools?: boolean; // Summarize tool descriptions for local models
  smartRouter?: Partial<SmartRouterConfig>; // Smart routing configuration
}

export async function createProxyServer(
  port: number,
  openrouterApiKey?: string,
  model?: string,
  monitorMode: boolean = false,
  anthropicApiKey?: string,
  modelMap?: { opus?: string; sonnet?: string; haiku?: string; subagent?: string },
  options: ProxyServerOptions = {}
): Promise<ProxyServer> {

  // Define handlers for different roles
  const nativeHandler = new NativeHandler(anthropicApiKey);
  const openRouterHandlers = new Map<string, ModelHandler>(); // Map from Target Model ID -> OpenRouter Handler
  const localProviderHandlers = new Map<string, ModelHandler>(); // Map from Target Model ID -> Local Provider Handler

  // Helper to get or create OpenRouter handler for a target model
  const getOpenRouterHandler = (targetModel: string): ModelHandler => {
      if (!openRouterHandlers.has(targetModel)) {
          openRouterHandlers.set(targetModel, new OpenRouterHandler(targetModel, openrouterApiKey, port));
      }
      return openRouterHandlers.get(targetModel)!;
  };

  // Local provider options
  const localProviderOptions: LocalProviderOptions = {
    summarizeTools: options.summarizeTools,
  };

  // Smart router configuration - deep merge to preserve defaults
  const defaultConfig = getDefaultSmartRouterConfig();
  const smartRouterConfig: SmartRouterConfig = {
    ...defaultConfig,
    enabled: options.smartRouter?.enabled ?? defaultConfig.enabled,
    routerModel: options.smartRouter?.routerModel || defaultConfig.routerModel,
    routerApiKey: options.smartRouter?.routerApiKey || openrouterApiKey,
    models: {
      simple: options.smartRouter?.models?.simple || defaultConfig.models.simple,
      medium: options.smartRouter?.models?.medium || defaultConfig.models.medium,
      complex: options.smartRouter?.models?.complex || defaultConfig.models.complex,
      reasoning: options.smartRouter?.models?.reasoning || defaultConfig.models.reasoning,
    },
    cacheEnabled: options.smartRouter?.cacheEnabled ?? defaultConfig.cacheEnabled,
    cacheTTL: options.smartRouter?.cacheTTL ?? defaultConfig.cacheTTL,
  };

  // Helper to get or create Local Provider handler for a target model
  const getLocalProviderHandler = (targetModel: string): ModelHandler | null => {
      if (localProviderHandlers.has(targetModel)) {
          return localProviderHandlers.get(targetModel)!;
      }

      // Check for prefix-based local provider (ollama/, lmstudio/, etc.)
      const resolved = resolveProvider(targetModel);
      if (resolved) {
          const handler = new LocalProviderHandler(resolved.provider, resolved.modelName, port, localProviderOptions);
          localProviderHandlers.set(targetModel, handler);
          log(`[Proxy] Created local provider handler: ${resolved.provider.name}/${resolved.modelName}`);
          return handler;
      }

      // Check for URL-based model (http://localhost:11434/llama3)
      const urlParsed = parseUrlModel(targetModel);
      if (urlParsed) {
          const provider = createUrlProvider(urlParsed);
          const handler = new LocalProviderHandler(provider, urlParsed.modelName, port, localProviderOptions);
          localProviderHandlers.set(targetModel, handler);
          log(`[Proxy] Created URL-based local provider handler: ${urlParsed.baseUrl}/${urlParsed.modelName}`);
          return handler;
      }

      return null;
  };

  // Pre-initialize handlers for mapped models to ensure warm-up (context window fetch etc)
  const initHandler = (m: string | undefined) => {
      if (!m) return;
      const localHandler = getLocalProviderHandler(m);
      if (!localHandler && m.includes("/")) getOpenRouterHandler(m);
  };
  initHandler(model);
  initHandler(modelMap?.opus);
  initHandler(modelMap?.sonnet);
  initHandler(modelMap?.haiku);
  initHandler(modelMap?.subagent);

  // Get handler for a specific target model (internal use)
  const getHandlerForModel = (target: string): ModelHandler => {
      // Check for Local Provider (ollama/, lmstudio/, vllm/, or URL)
      const localHandler = getLocalProviderHandler(target);
      if (localHandler) return localHandler;

      // Native vs OpenRouter Decision
      // Heuristic: OpenRouter models have "/", Native ones don't.
      const isNative = !target.includes("/");

      if (isNative) {
          return nativeHandler;
      }

      // OpenRouter Handler
      return getOpenRouterHandler(target);
  };

  // Main request handler - now async for smart routing
  const getHandlerForRequest = async (requestedModel: string, body?: any): Promise<{ handler: ModelHandler; taskType?: TaskType; smartRouted: boolean }> => {
      // 1. Monitor Mode Override
      if (monitorMode) return { handler: nativeHandler, smartRouted: false };

      // 2. Try smart routing if enabled and body is available
      if (smartRouterConfig.enabled && body) {
          try {
              const routeResult = await routeRequest(body, smartRouterConfig);
              log(`[Proxy] Smart routing: ${routeResult.taskType} -> ${routeResult.model}${routeResult.cached ? " (cached)" : ""}`);
              return {
                  handler: getHandlerForModel(routeResult.model),
                  taskType: routeResult.taskType,
                  smartRouted: true
              };
          } catch (error) {
              log(`[Proxy] Smart routing error, falling back to default: ${error}`);
          }
      }

      // 3. Fallback: Resolve target model based on mappings or defaults
      let target = model || requestedModel;

      const req = requestedModel.toLowerCase();
      if (modelMap) {
          if (req.includes("opus") && modelMap.opus) target = modelMap.opus;
          else if (req.includes("sonnet") && modelMap.sonnet) target = modelMap.sonnet;
          else if (req.includes("haiku") && modelMap.haiku) target = modelMap.haiku;
      }

      return { handler: getHandlerForModel(target), smartRouted: false };
  };

  const app = new Hono();
  app.use("*", cors());

  app.get("/", (c) => c.json({
      status: "ok",
      message: "Claudish Proxy with Smart Router",
      config: {
          mode: monitorMode ? "monitor" : "hybrid",
          mappings: modelMap,
          smartRouter: {
              enabled: smartRouterConfig.enabled,
              routerModel: smartRouterConfig.routerModel,
              models: smartRouterConfig.models,
              cacheEnabled: smartRouterConfig.cacheEnabled
          }
      }
  }));
  app.get("/health", (c) => c.json({ status: "ok" }));

  // Token counting
  app.post("/v1/messages/count_tokens", async (c) => {
      try {
          const body = await c.req.json();
          const reqModel = body.model || "claude-3-opus-20240229";
          const { handler } = await getHandlerForRequest(reqModel);

          // If native, we just forward. OpenRouter needs estimation.
          if (handler instanceof NativeHandler) {
              const headers: any = { "Content-Type": "application/json" };
              if (anthropicApiKey) headers["x-api-key"] = anthropicApiKey;

              const res = await fetch("https://api.anthropic.com/v1/messages/count_tokens", { method: "POST", headers, body: JSON.stringify(body) });
              return c.json(await res.json());
          } else {
              // OpenRouter handler logic (estimation)
              const txt = JSON.stringify(body);
              return c.json({ input_tokens: Math.ceil(txt.length / 4) });
          }
      } catch (e) { return c.json({ error: String(e) }, 500); }
  });

  app.post("/v1/messages", async (c) => {
      try {
          const body = await c.req.json();
          const { handler, taskType, smartRouted } = await getHandlerForRequest(body.model, body);

          if (smartRouted && taskType) {
              log(`[Proxy] Request routed via smart router: ${taskType}`);
          }

          // Route
          return handler.handle(c, body);
      } catch (e) {
          log(`[Proxy] Error: ${e}`);
          return c.json({ error: { type: "server_error", message: String(e) } }, 500);
      }
  });

  const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });

  // Port resolution
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr?.port ? addr.port : port;
  if (actualPort !== port) port = actualPort;

  log(`[Proxy] Server started on port ${port}`);

  return {
      port,
      url: `http://127.0.0.1:${port}`,
      shutdown: async () => {
          return new Promise<void>((resolve) => server.close((e) => resolve()));
      }
  };
}

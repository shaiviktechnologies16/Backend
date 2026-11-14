import { OllamaEmbeddingProvider } from "./ollama/ollama.embedding.provider.js";
import { OpenAICompatibleEmbeddingProvider } from "./openai-compatible/openai-compatible.embedding.provider.js";

export function createEmbeddingProviderFactory({
  getPlatformConfigUseCase,
  getPlatformApiKeyValueUseCase,
}) {
  const providers = {
    ollama: new OllamaEmbeddingProvider({
      getPlatformConfigUseCase,
    }),
    openai: new OpenAICompatibleEmbeddingProvider({
      getPlatformApiKeyValueUseCase,
    }),
  };
  providers.openrouter = providers.openai;

  return {
    getProvider(providerName) {
      const provider = providers[providerName?.toLowerCase()];

      if (!provider) {
        throw new Error(`Unsupported embedding provider: ${providerName}`);
      }

      return provider;
    },
  };
}

import OpenAI from "openai";
import { EmbeddingProvider } from "../embedding.provider.js";
import { ProviderError } from "../../../common/errors/ProviderError.js";

export class OpenAICompatibleEmbeddingProvider extends EmbeddingProvider {
  constructor({
    getPlatformApiKeyValueUseCase = null,
    clientFactory = (options) => new OpenAI(options),
  } = {}) {
    super();
    this.getPlatformApiKeyValueUseCase = getPlatformApiKeyValueUseCase;
    this.clientFactory = clientFactory;
  }

  async getClient(model) {
    let apiKey = null;

    if (this.getPlatformApiKeyValueUseCase) {
      try {
        apiKey = await this.getPlatformApiKeyValueUseCase.execute("openai");
      } catch {
        apiKey = null;
      }
    }

    apiKey ||= process.env.OPENROUTER_API_KEY?.trim();
    apiKey ||= process.env.OPENAI_API_KEY?.trim();

    if (!apiKey) {
      throw new ProviderError(
        "OpenAI-compatible embedding provider API key is not configured.",
        { provider: "openai", model },
      );
    }

    const configuredBaseUrl = process.env.OPENAI_BASE_URL?.trim();
    const usesOpenRouter =
      model.includes("/") || Boolean(process.env.OPENROUTER_API_KEY?.trim());
    const baseURL =
      configuredBaseUrl ||
      (usesOpenRouter ? "https://openrouter.ai/api/v1" : undefined);
    const appName = process.env.OPENROUTER_APP_NAME || "Shaivik AI SaaS";
    const siteUrl =
      process.env.OPENROUTER_SITE_URL || "https://shaiviktechnologies.in";

    return this.clientFactory({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
      ...(baseURL?.includes("openrouter.ai")
        ? {
            defaultHeaders: {
              "HTTP-Referer": siteUrl,
              "X-Title": appName,
              "X-OpenRouter-Title": appName,
            },
          }
        : {}),
    });
  }

  async embed(texts, { model, dimensions = null } = {}) {
    if (!model) {
      throw new ProviderError("Embedding model is required.", {
        provider: "openai",
      });
    }

    if (!Array.isArray(texts) || texts.length === 0) return [];

    try {
      const client = await this.getClient(model);
      const embeddings = [];
      const requestedDimensions =
        dimensions ??
        (model.includes("text-embedding-3-") ? 768 : null);

      for (let offset = 0; offset < texts.length; offset += 32) {
        const batch = texts.slice(offset, offset + 32);
        const response = await client.embeddings.create({
          model,
          input: batch,
          ...(requestedDimensions ? { dimensions: requestedDimensions } : {}),
        });
        const ordered = [...(response.data || [])].sort(
          (a, b) => a.index - b.index,
        );

        if (ordered.length !== batch.length) {
          throw new ProviderError("Embedding response count was incomplete.", {
            provider: "openai",
            model,
          });
        }

        embeddings.push(...ordered.map((item) => item.embedding));
      }

      return embeddings;
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError("OpenAI-compatible embedding request failed.", {
        provider: "openai",
        model,
        cause: error,
      });
    }
  }
}

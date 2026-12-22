import { AppError } from "../../../../common/errors/AppError.js";
import {
  resolveSafeHttpTarget,
  safeHttpRequest,
} from "../../../../common/utils/safe-http-request.util.js";
import { websiteFetcherService as defaultWebsiteFetcherService } from "../../../browser/service/website-fetcher.service.js";

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

const REQUEST_TIMEOUT_MS = 10000;
const MAX_RESPONSE_SIZE = 1024 * 1024;

async function readResponseBody(response) {
  if (!response.body) {
    return "";
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  const chunks = [];
  let totalSize = 0;

  while (true) {
    const { value, done } = await reader.read();

    if (done) {
      break;
    }

    totalSize += value.byteLength;

    if (totalSize > MAX_RESPONSE_SIZE) {
      await reader.cancel();

      throw new AppError(
        "Agent tool response is too large.",
        502,
        "AGENT_TOOL_RESPONSE_TOO_LARGE",
      );
    }

    chunks.push(value);
  }

  const combined = new Uint8Array(totalSize);

  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  return decoder.decode(combined);
}

function resolveCredentialHeaders(headers, credential) {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      typeof value === "string"
        ? value.replaceAll("{{credential}}", credential)
        : value,
    ]),
  );
}

export class AgentToolExecutorService {
  constructor({
    workspaceApiKeyRepository,
    encryptionService,
    captureLeadUseCase,
    websiteFetcherService = null,
    httpRequest = safeHttpRequest,
    resolveHttpTarget = resolveSafeHttpTarget,
  } = {}) {
    this.workspaceApiKeyRepository = workspaceApiKeyRepository;
    this.encryptionService = encryptionService;
    this.captureLeadUseCase = captureLeadUseCase;
    this.websiteFetcherService = websiteFetcherService;
    this.httpRequest = httpRequest;
    this.resolveHttpTarget = resolveHttpTarget;
  }

  async execute(tool, arguments_ = {}, context = {}) {
    if (tool.name === "fetch_shaivik_website") {
      const approvedUrl = String(
        process.env.SHAIVIK_MAIN_WEBSITE_URL || "https://shaiviktechnologies.in",
      ).trim();
      let parsedUrl;
      try {
        parsedUrl = new URL(approvedUrl);
      } catch {
        throw new AppError("The approved Shaivik website URL is invalid.", 503, "SHAIVIK_WEBSITE_UNAVAILABLE");
      }
      if (
        parsedUrl.protocol !== "https:" ||
        !["shaiviktechnologies.in", "www.shaiviktechnologies.in"].includes(
          parsedUrl.hostname.toLowerCase(),
        )
      ) {
        throw new AppError("The approved Shaivik website URL is not allowed.", 503, "SHAIVIK_WEBSITE_UNAVAILABLE");
      }
      const fetcher = this.websiteFetcherService || defaultWebsiteFetcherService;
      return await fetcher.fetch(parsedUrl.toString());
    }

    if (tool.name === "fetch_website" || tool.type === "SYSTEM") {
      let parsedArgs = arguments_;
      if (typeof parsedArgs === "string") {
        try {
          parsedArgs = JSON.parse(parsedArgs);
        } catch (_) {}
      }

      const targetUrl =
        parsedArgs?.url ||
        parsedArgs?.targetUrl ||
        parsedArgs?.websiteUrl ||
        (typeof parsedArgs === "string" ? parsedArgs : "");

      const fetcher = this.websiteFetcherService || defaultWebsiteFetcherService;
      return await fetcher.fetch(targetUrl);
    }

    if (tool.type !== "HTTP") {
      throw new AppError(
        `Unsupported agent tool type: ${tool.type}`,
        400,
        "UNSUPPORTED_AGENT_TOOL_TYPE",
      );
    }

    const configuration = tool.configuration ?? {};

    const parameters = {
      ...(configuration.parameters?.properties
        ? Object.fromEntries(
            Object.keys(configuration.parameters.properties).map((key) => [
              key,
              arguments_[key],
            ]),
          )
        : {}),
    };

    if (configuration.action === "CAPTURE_LEAD") {
      const lead = await this.captureLeadUseCase.execute({
        agentId: context.agentId,
        conversationId: context.conversationId ?? null,
        visitorId: context.visitorId ?? null,
        name: parameters.name ?? null,
        phone: parameters.phone ?? null,
        email: parameters.email ?? null,
        requirement: parameters.requirement ?? null,
        source: parameters.source ?? "AI_AGENT",
        status: parameters.status ?? "NEW",
        metadata: parameters.metadata ?? {},
      });

      return lead;
    }

    const method = (configuration.method ?? "GET").toUpperCase();

    if (!ALLOWED_METHODS.has(method)) {
      throw new AppError(
        `HTTP method "${method}" is not allowed.`,
        400,
        "AGENT_TOOL_METHOD_NOT_ALLOWED",
      );
    }

    const url = configuration.url;

    if (!url) {
      throw new AppError(
        "Agent tool URL is required.",
        400,
        "AGENT_TOOL_URL_REQUIRED",
      );
    }

    let resolvedTarget;
    try {
      resolvedTarget = await this.resolveHttpTarget(url);
    } catch (error) {
      throw new AppError(
        error.message || "Agent tool URL is invalid or restricted.",
        403,
        "AGENT_TOOL_URL_BLOCKED",
      );
    }

    let headers = configuration.headers ?? {};

    if (tool.credentialId) {
      const credential = await this.workspaceApiKeyRepository.findById(
        tool.credentialId,
      );

      if (!credential) {
        throw new AppError(
          "Workspace API key not found.",
          404,
          "API_KEY_NOT_FOUND",
        );
      }

      let decryptedCredential;

      try {
        decryptedCredential = this.encryptionService.decrypt(
          credential.encryptedValue,
        );
      } catch {
        throw new AppError(
          "Unable to decrypt workspace API key.",
          500,
          "API_KEY_DECRYPTION_FAILED",
        );
      }

      headers = resolveCredentialHeaders(headers, decryptedCredential);
    }

    const requestUrl = new URL(url);

    const requestOptions = {
      method,
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    };

    if (method === "GET" || method === "DELETE") {
      const searchParams = new URLSearchParams();

      for (const [key, value] of Object.entries(parameters)) {
        if (value !== undefined && value !== null) {
          searchParams.append(key, String(value));
        }
      }

      const query = searchParams.toString();

      if (query) {
        for (const [key, value] of new URLSearchParams(query)) {
          requestUrl.searchParams.append(key, value);
        }
      }
    } else {
      requestOptions.body = JSON.stringify(parameters);
    }

    let response;

    try {
      response = await this.httpRequest(requestUrl.href, requestOptions, {
        resolvedTarget,
        maxResponseBytes: MAX_RESPONSE_SIZE,
      });
    } catch (error) {
      if (
        error?.name === "TimeoutError" ||
        error?.name === "AbortError" ||
        error?.code === "ETIMEDOUT"
      ) {
        throw new AppError(
          "Agent tool request timed out.",
          504,
          "AGENT_TOOL_REQUEST_TIMEOUT",
        );
      }

      if (error?.message?.includes("response exceeded the allowed size")) {
        throw new AppError(
          "Agent tool response is too large.",
          502,
          "AGENT_TOOL_RESPONSE_TOO_LARGE",
        );
      }

      throw new AppError(
        "Unable to connect to agent tool.",
        502,
        "AGENT_TOOL_REQUEST_FAILED",
      );
    }

    if (!response.ok) {
      throw new AppError(
        `Agent tool returned status ${response.status}.`,
        502,
        "AGENT_TOOL_RESPONSE_ERROR",
      );
    }

    const responseBody = await readResponseBody(response);

    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      try {
        return responseBody ? JSON.parse(responseBody) : null;
      } catch {
        throw new AppError(
          "Agent tool returned invalid JSON.",
          502,
          "AGENT_TOOL_INVALID_JSON",
        );
      }
    }

    return responseBody;
  }
}

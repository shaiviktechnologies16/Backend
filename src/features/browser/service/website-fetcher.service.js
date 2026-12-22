import {
  resolveSafeHttpTarget,
  safeHttpRequest,
} from "../../../common/utils/safe-http-request.util.js";

const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_CONTENT_LENGTH_BYTES = 1024 * 1024; // 1 MB
const MAX_EXTRACTED_TEXT_LENGTH = 4000; // Concise length for LLM context

const ALLOWED_CONTENT_TYPES = [
  "text/html",
  "text/plain",
  "text/markdown",
  "application/xhtml+xml",
  "application/xml",
  "application/json",
];

function getLogSafeUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "<invalid-url>";
  }
}

export class WebsiteFetcherService {
  constructor(options = {}) {
    this.timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
    this.maxRedirects = options.maxRedirects || MAX_REDIRECTS;
    this.maxBytes = options.maxBytes || MAX_CONTENT_LENGTH_BYTES;
    this.maxTextLength = options.maxTextLength || MAX_EXTRACTED_TEXT_LENGTH;
    this.userAgent =
      options.userAgent ||
      "ShaivikAI-Bot/1.0 (+https://shaiviktechnologies.in; Customer Support Assistant)";
  }

  /**
   * Validate a target URL for SSRF prevention, protocol validity, and host safety.
   */
  async validateUrl(targetUrl) {
    const resolved = await resolveSafeHttpTarget(targetUrl);
    return resolved.url;
  }

  /**
   * Safely read response body with size limit to prevent memory exhaustion / zip bombs.
   */
  async readLimitedResponseBody(response) {
    if (!response.body) {
      return "";
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: false });
    const chunks = [];
    let bytesReceived = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        bytesReceived += value.byteLength;
        if (bytesReceived > this.maxBytes) {
          try {
            await reader.cancel();
          } catch (_) {}
          throw new Error(`Website response exceeded maximum allowed size of 1 MB.`);
        }

        chunks.push(value);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch (_) {}
    }

    const totalBuffer = new Uint8Array(bytesReceived);
    let offset = 0;
    for (const chunk of chunks) {
      totalBuffer.set(chunk, offset);
      offset += chunk.length;
    }

    return decoder.decode(totalBuffer);
  }

  /**
   * Extract page title and clean readable text from HTML markup.
   */
  extractReadableContent(html, rawUrl) {
    if (!html || typeof html !== "string") {
      return { title: "", content: "" };
    }

    // 1. Extract <title>
    let title = "";
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch && titleMatch[1]) {
      title = this.decodeHtmlEntities(titleMatch[1].trim());
    }

    const images = [];
    const imagePattern = /<img\b[^>]*?src\s*=\s*["']([^"']+)["'][^>]*>/gi;
    let imageMatch;
    while ((imageMatch = imagePattern.exec(html)) && images.length < 8) {
      try {
        const imageUrl = new URL(imageMatch[1], rawUrl);
        if (
          ["http:", "https:"].includes(imageUrl.protocol) &&
          !imageUrl.username &&
          !imageUrl.password
        ) {
          const altMatch = imageMatch[0].match(/\balt\s*=\s*["']([^"']*)["']/i);
          images.push({
            url: imageUrl.toString(),
            alt: this.decodeHtmlEntities(altMatch?.[1] || "Website image").slice(0, 160),
          });
        }
      } catch {
        // Ignore malformed image URLs; text extraction remains available.
      }
    }

    // 2. Strip non-content blocks: script, style, noscript, svg, iframe, head
    let cleaned = html
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
      .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ")
      .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ")
      .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, " ")
      .replace(/<head\b[^<]*(?:(?!<\/head>)<[^<]*)*<\/head>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ");

    // 3. Convert structural/block elements to newlines
    cleaned = cleaned
      .replace(/<\/(p|div|section|article|header|footer|nav|main|h[1-6]|li|tr|table)>/gi, "\n")
      .replace(/<(br|hr)\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ");

    // 4. Strip all remaining HTML tags
    cleaned = cleaned.replace(/<[^>]+>/g, " ");

    // 5. Decode HTML entities
    cleaned = this.decodeHtmlEntities(cleaned);

    // 6. Normalize whitespace: collapse horizontal whitespace and excessive newlines
    cleaned = cleaned
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join("\n");

    cleaned = cleaned.replace(/\n{3,}/g, "\n\n").trim();

    // 7. Concise truncation with indicator
    let isTruncated = false;
    if (cleaned.length > this.maxTextLength) {
      cleaned = cleaned.slice(0, this.maxTextLength);
      // Clean cut at last line break or period if possible
      const lastBreak = Math.max(cleaned.lastIndexOf("\n"), cleaned.lastIndexOf(". "));
      if (lastBreak > this.maxTextLength * 0.7) {
        cleaned = cleaned.slice(0, lastBreak + 1);
      }
      isTruncated = true;
    }

    if (isTruncated) {
      cleaned += `\n\n[Note: Content truncated for brevity. Showing first ${cleaned.length} characters.]`;
    }

    if (!title) {
      title = `Website: ${getLogSafeUrl(rawUrl)}`;
    }

    return { title, content: cleaned, images };
  }

  /**
   * Decode common HTML entities.
   */
  decodeHtmlEntities(str) {
    if (!str) return "";
    return str
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, dec) => {
        try {
          return String.fromCharCode(Number(dec));
        } catch {
          return "";
        }
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        try {
          return String.fromCharCode(parseInt(hex, 16));
        } catch {
          return "";
        }
      });
  }

  /**
   * Fetch a public website with manual redirect following, SSRF checks at every hop,
   * timeout handling, and clean text extraction.
   *
   * @param {string} url - Public URL to retrieve
   * @returns {Promise<{ status: "SUCCESS" | "ERROR", url: string, title?: string, content?: string, error?: string }>}
   */
  async fetch(url) {
    const startedAt = Date.now();
    let currentUrl = (url || "").trim();

    // If user provided a URL with a non-HTTP scheme, reject immediately
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(currentUrl)) {
      if (!/^https?:\/\//i.test(currentUrl)) {
        const scheme = currentUrl.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/)?.[1] || "unknown";
        console.warn("[WEBSITE_FETCHER_BLOCKED_SCHEME]", { scheme });
        return {
          status: "ERROR",
          url: getLogSafeUrl(currentUrl),
          error: "Could not retrieve website: Protocol is not supported. Only HTTP and HTTPS are allowed.",
        };
      }
    } else if (currentUrl) {
      // If user provided a domain without protocol (e.g. "shaiviktechnologies.in"), default to https://
      currentUrl = `https://${currentUrl}`;
    }

    console.log("[WEBSITE_FETCHER_START]", { url: getLogSafeUrl(currentUrl) });

    try {
      let redirectCount = 0;
      let finalResponse = null;
      let finalUrl = currentUrl;

      while (redirectCount <= this.maxRedirects) {
        // Resolve once, reject any private answers, and pin the actual request
        // to that checked address. Redirects are handled manually below.
        const resolvedTarget = await resolveSafeHttpTarget(currentUrl);

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

        let response;
        try {
          response = await safeHttpRequest(resolvedTarget.url, {
            method: "GET",
            headers: {
              "User-Agent": this.userAgent,
              Accept:
                "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
              "Accept-Language": "en-US,en;q=0.9,te;q=0.8",
            },
            signal: controller.signal,
          }, {
            resolvedTarget,
            maxResponseBytes: this.maxBytes,
          });
        } catch (fetchErr) {
          if (fetchErr.name === "AbortError" || controller.signal.aborted) {
            throw new Error(`Request timed out after ${this.timeoutMs / 1000} seconds.`);
          }
          throw new Error(`Failed to establish connection: ${fetchErr.message}`);
        } finally {
          clearTimeout(timeoutId);
        }

        // Handle redirects manually
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          redirectCount++;
          if (redirectCount > this.maxRedirects) {
            throw new Error(`Exceeded maximum redirect limit of ${this.maxRedirects}.`);
          }

          const locationHeader = response.headers.get("location");
          if (!locationHeader) {
            throw new Error(`Received HTTP ${response.status} redirect without a Location header.`);
          }

          const nextUrl = new URL(locationHeader, currentUrl).href;
          console.log("[WEBSITE_FETCHER_REDIRECT]", {
            from: getLogSafeUrl(currentUrl),
            to: getLogSafeUrl(nextUrl),
            hop: redirectCount,
          });
          currentUrl = nextUrl;
          finalUrl = currentUrl;
          continue;
        }

        finalResponse = response;
        finalUrl = currentUrl;
        break;
      }

      if (!finalResponse) {
        throw new Error("No response received from target website.");
      }

      if (!finalResponse.ok) {
        throw new Error(
          `Website returned HTTP error ${finalResponse.status} (${finalResponse.statusText || "Error"}).`
        );
      }

      const contentTypeHeader = finalResponse.headers.get("content-type") || "";
      const isAllowedType = ALLOWED_CONTENT_TYPES.some((type) =>
        contentTypeHeader.toLowerCase().includes(type),
      );

      if (!isAllowedType && contentTypeHeader) {
        throw new Error(
          `Unsupported website content-type: "${contentTypeHeader}". Only HTML and text documents can be retrieved.`
        );
      }

      const rawBody = await this.readLimitedResponseBody(finalResponse);

      let extractedTitle = "";
      let extractedContent = "";
      let extractedImages = [];

      if (contentTypeHeader.toLowerCase().includes("application/json")) {
        extractedTitle = `JSON Content from ${finalUrl}`;
        extractedContent = rawBody.slice(0, this.maxTextLength);
      } else {
        const extracted = this.extractReadableContent(rawBody, finalUrl);
        extractedTitle = extracted.title;
        extractedContent = extracted.content;
        extractedImages = extracted.images || [];
      }

      const durationMs = Date.now() - startedAt;
      console.log("[WEBSITE_FETCHER_SUCCESS]", {
        url: getLogSafeUrl(finalUrl),
        title: extractedTitle,
        contentLength: extractedContent.length,
        durationMs,
      });

      return {
        status: "SUCCESS",
        url: getLogSafeUrl(finalUrl),
        title: extractedTitle,
        content: extractedContent,
        images: extractedImages,
        fetchedAt: new Date().toISOString(),
      };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      console.warn("[WEBSITE_FETCHER_ERROR]", {
        url: getLogSafeUrl(currentUrl),
        error: err.message,
        durationMs,
      });

      return {
        status: "ERROR",
        url: getLogSafeUrl(currentUrl),
        error: `Could not retrieve website: ${err.message}`,
      };
    }
  }
}

export const websiteFetcherService = new WebsiteFetcherService();

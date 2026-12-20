import { v2 as cloudinary } from "cloudinary";
import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import http from "http";
import https from "https";
import { StorageProvider } from "./storage.provider.js";
import { AppError } from "../../../../common/errors/AppError.js";
import { UploadPurpose } from "../../domain/constants/upload-purpose.js";

export class CloudinaryStorageProvider extends StorageProvider {
  constructor() {
    super();

    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });

    this.cloudinary = cloudinary;
    this.usageCache = null;
    this.usageCacheExpiresAt = 0;
  }

  async upload({
    buffer,
    originalName,
    mimeType,
    purpose,
    organizationId,
    projectId,
  }) {
    try {
      const isPrivateKnowledgeFile = purpose === UploadPurpose.KNOWLEDGE_FILE;
      const folderParts = [
        "shaivik-ai",
        purpose,
        organizationId,
        projectId,
      ].filter(Boolean);

      const folder = folderParts.join("/");

      const basePublicId = `${Date.now()}-${originalName
        .replace(/\.[^/.]+$/, "")
        .replace(/[^a-zA-Z0-9-_]/g, "-")}`;
      // Cloudinary raw assets require the extension to be part of the public ID.
      const publicId = isPrivateKnowledgeFile
        ? `${basePublicId}${path.extname(originalName || "").toLowerCase() || ".bin"}`
        : basePublicId;

      const result = await new Promise((resolve, reject) => {
        let isSettled = false;
        const timeoutTimer = setTimeout(() => {
          if (!isSettled) {
            isSettled = true;
            reject(
              new AppError(
                "Cloudinary upload timed out after 30 seconds.",
                504,
                "UPLOAD_TIMEOUT",
              ),
            );
          }
        }, 30000);

        const uploadStream = this.cloudinary.uploader.upload_stream(
          {
            folder,
            public_id: publicId,
            resource_type: isPrivateKnowledgeFile ? "raw" : "auto",
            ...(isPrivateKnowledgeFile ? { type: "authenticated" } : {}),
            use_filename: false,
            unique_filename: false,
          },
          (error, uploadResult) => {
            clearTimeout(timeoutTimer);
            if (isSettled) return;
            isSettled = true;

            if (error) {
              reject(error);
              return;
            }

            resolve(uploadResult);
          },
        );

        uploadStream.end(buffer);
      });

      const storageKey = result.public_id;
      const url = isPrivateKnowledgeFile
        ? this.getPrivateDownloadUrl(storageKey, originalName)
        : result.secure_url;

      return {
        provider: "CLOUDINARY",
        key: storageKey,
        url,
      };
    } catch (error) {
      console.error("Cloudinary upload failed:", error);

      throw new AppError("File upload failed.", 500, "UPLOAD_FAILED");
    }
  }

  async delete(key, purpose = null, resourceTypeOrMimeType = null) {
    if (!key) {
      return;
    }

    try {
      const resourceType =
        purpose === UploadPurpose.KNOWLEDGE_FILE
          ? "raw"
          : ["image", "video", "raw"].includes(resourceTypeOrMimeType)
            ? resourceTypeOrMimeType
            : resourceTypeOrMimeType?.startsWith("video/")
              ? "video"
              : resourceTypeOrMimeType?.startsWith("image/")
                ? "image"
                : "raw";
      const result = await this.cloudinary.uploader.destroy(key, {
        resource_type: resourceType,
        ...(purpose === UploadPurpose.KNOWLEDGE_FILE
          ? { type: "authenticated" }
          : {}),
        invalidate: true,
      });
      if (result?.result !== "ok" && result?.result !== "not found") {
        throw new Error("Cloudinary did not confirm upload deletion.");
      }
    } catch (error) {
      throw new AppError(
        "Stored upload could not be deleted.",
        502,
        "STORAGE_DELETE_FAILED",
      );
    }
  }

  async getStorageUsage() {
    const provider = "Cloudinary";
    const configured = Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET,
    );
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME || null;
    if (!configured) {
      return {
        provider,
        cloudName,
        configured: false,
        reason: "not_configured",
        available: false,
        usedBytes: null,
        capacityBytes: null,
        remainingBytes: null,
        usedPercent: null,
      };
    }

    if (this.usageCache && Date.now() < this.usageCacheExpiresAt) {
      return this.usageCache;
    }

    try {
      const report = await this.cloudinary.api.usage();
      const usedBytes = Number(report?.storage?.usage);
      const capacityBytes = Number(report?.storage?.limit);
      const hasUsed = Number.isFinite(usedBytes) && usedBytes >= 0;
      const hasCapacity = Number.isFinite(capacityBytes) && capacityBytes > 0;
      const result = {
        provider,
        cloudName,
        configured: true,
        available: hasUsed && hasCapacity,
        reason: hasUsed && hasCapacity ? null : "quota_unreported",
        usedBytes: hasUsed ? usedBytes : null,
        capacityBytes: hasCapacity ? capacityBytes : null,
        remainingBytes:
          hasUsed && hasCapacity ? Math.max(0, capacityBytes - usedBytes) : null,
        usedPercent:
          hasUsed && hasCapacity
            ? Math.min(100, (usedBytes / capacityBytes) * 100)
            : null,
      };
      this.usageCache = result;
      this.usageCacheExpiresAt = Date.now() + 5 * 60 * 1000;
      return result;
    } catch (error) {
      console.warn("Cloudinary usage lookup failed:", error?.message || error);
      return {
        provider,
        cloudName,
        configured: true,
        reason: "unreachable",
        available: false,
        usedBytes: null,
        capacityBytes: null,
        remainingBytes: null,
        usedPercent: null,
      };
    }
  }

  async getUrl(key) {
    if (!key) {
      return null;
    }

    return this.cloudinary.url(key, {
      secure: true,
      resource_type: "auto",
    });
  }

  getDownloadUrl(key) {
    if (!key) return null;
    return this.cloudinary.url(key, {
      secure: true,
      resource_type: "auto",
      flags: "attachment",
    });
  }

  getResourceType(uploadRecord) {
    const urlResourceType = uploadRecord.storageUrl
      ?.match(
        /\/(image|video|raw)\/(?:upload|private|authenticated|download)(?:\/|[?#]|$)/i,
      )?.[1]
      ?.toLowerCase();
    if (urlResourceType) return urlResourceType;

    if (uploadRecord.mimeType?.startsWith("image/")) return "image";
    if (
      uploadRecord.mimeType?.startsWith("audio/") ||
      uploadRecord.mimeType?.startsWith("video/")
    ) {
      return "video";
    }
    return "raw";
  }

  getPrivateDownloadUrl(storageKey, originalName, resourceType = "raw") {
    const format = path.extname(originalName || "").slice(1) || "bin";
    return this.cloudinary.utils.private_download_url(storageKey, format, {
      resource_type: resourceType,
      type: "authenticated",
      secure: true,
      attachment: true,
      expires_at: Math.floor(Date.now() / 1000) + 300,
    });
  }

  async downloadToTemp(uploadRecord, targetFilePath) {
    // 1. If key exists locally (e.g. testing fallback), check disk existence
    if (uploadRecord.storageKey) {
      try {
        const candidate = path.resolve(uploadRecord.storageKey);
        const stats = await fs.stat(candidate);
        if (stats.isFile() && stats.size > 0) {
          await fs.mkdir(path.dirname(targetFilePath), { recursive: true });
          await fs.copyFile(candidate, targetFilePath);
          return targetFilePath;
        }
      } catch {}
    }

    // 2. Resolve download URL
    let url =
      uploadRecord.purpose === UploadPurpose.KNOWLEDGE_FILE &&
      uploadRecord.storageKey
        ? this.getPrivateDownloadUrl(
            uploadRecord.storageKey,
            uploadRecord.originalName,
            this.getResourceType(uploadRecord),
          )
        : uploadRecord.storageUrl;
    if (!url && uploadRecord.storageKey) {
      url = await this.getUrl(uploadRecord.storageKey);
    }

    if (!url) {
      throw new AppError(
        `Cloudinary URL not available for upload ${uploadRecord.id}`,
        404,
        "STORAGE_URL_NOT_FOUND",
      );
    }

    await fs.mkdir(path.dirname(targetFilePath), { recursive: true });

    return new Promise((resolve, reject) => {
      const httpModule = url.startsWith("https") ? https : http;
      const fileStream = fsSync.createWriteStream(targetFilePath);

      const handleResponse = (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          const redirectUrl = res.headers.location;
          const redirectModule = redirectUrl.startsWith("https") ? https : http;
          redirectModule.get(redirectUrl, handleResponse).on("error", (err) => {
            fileStream.close();
            reject(
              new AppError(
                `Download redirect error: ${err.message}`,
                500,
                "CLOUDINARY_DOWNLOAD_FAILED",
              ),
            );
          });
          return;
        }

        if (res.statusCode !== 200) {
          fileStream.close();
          return reject(
            new AppError(
              `Failed to download asset from Cloudinary (HTTP ${res.statusCode})`,
              500,
              "CLOUDINARY_DOWNLOAD_FAILED",
            ),
          );
        }

        res.pipe(fileStream);
        fileStream.on("finish", () => {
          fileStream.close(() => resolve(targetFilePath));
        });
      };

      const request = httpModule.get(url, handleResponse);
      request.on("error", (err) => {
        fileStream.close();
        fsSync.unlink(targetFilePath, () => {});
        reject(
          new AppError(
            `Cloudinary download stream error: ${err.message}`,
            500,
            "CLOUDINARY_DOWNLOAD_ERROR",
          ),
        );
      });
    });
  }
}

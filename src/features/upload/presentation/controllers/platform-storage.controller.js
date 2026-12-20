import { asyncHandler } from "../../../../common/utils/asyncHandler.js";
import { UploadRules } from "../../domain/constants/upload-rules.js";
import { UploadPurpose } from "../../domain/constants/upload-purpose.js";
import { AppError } from "../../../../common/errors/AppError.js";

const safeUpload = (upload) => ({
  ...upload,
  storageKey:
    upload.storageProvider === "CLOUDINARY" ? upload.storageKey : null,
});
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class PlatformStorageController {
  constructor({
    uploadRepository,
    storageProvider,
    localStorageProvider,
    uploadFileUseCase,
    organizationRepository,
  }) {
    this.uploadRepository = uploadRepository;
    this.storageProvider = storageProvider;
    this.localStorageProvider = localStorageProvider;
    this.uploadFileUseCase = uploadFileUseCase;
    this.organizationRepository = organizationRepository;
  }

  overview = asyncHandler(async (_req, res) => {
    const summary = await this.uploadRepository.getManagedSummary();
    const recent = await this.uploadRepository.listManaged({
      page: 1,
      limit: 8,
    });
    let storageProvider = {
      provider: "Cloudinary",
      cloudName: null,
      configured: false,
      reason: "not_configured",
      available: false,
      usedBytes: null,
      capacityBytes: null,
      remainingBytes: null,
      usedPercent: null,
    };
    if (typeof this.storageProvider.getStorageUsage === "function") {
      try {
        storageProvider = await this.storageProvider.getStorageUsage();
      } catch {
        // Provider capacity is informational; keep the storage overview usable.
      }
    }
    res.json({
      success: true,
      data: {
        ...summary,
        storageProvider,
        recent: recent.items.map(safeUpload),
      },
    });
  });

  listFiles = asyncHandler(async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 25),
    );
    const allowedKinds = new Set([
      "images",
      "files",
      "videos",
      "audio",
      "documents",
    ]);
    const kind = allowedKinds.has(req.query.kind) ? req.query.kind : "files";
    const organizationId =
      typeof req.query.organizationId === "string"
        ? req.query.organizationId
        : null;
    if (organizationId && !UUID_PATTERN.test(organizationId))
      throw new AppError(
        "Invalid organization filter.",
        400,
        "INVALID_ORGANIZATION_ID",
      );
    const parseDate = (value) => {
      if (value === undefined || value === "") return null;
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== value
      )
        throw new AppError("Invalid date filter.", 400, "INVALID_DATE_FILTER");
      return parsed;
    };
    const dateFrom = parseDate(req.query.dateFrom);
    const dateTo = parseDate(req.query.dateTo);
    if (dateFrom && dateTo && dateFrom > dateTo)
      throw new AppError(
        "Start date must be before end date.",
        400,
        "INVALID_DATE_FILTER",
      );
    const result = await this.uploadRepository.listManaged({
      page,
      limit,
      search: String(req.query.search || "")
        .trim()
        .slice(0, 120),
      kind,
      organizationId,
      dateFrom,
      dateToExclusive: dateTo ? new Date(dateTo.getTime() + 86400000) : null,
    });
    res.json({
      success: true,
      data: result.items.map(safeUpload),
      meta: {
        total: result.total,
        page,
        limit,
        totalPages: Math.ceil(result.total / limit),
      },
    });
  });

  detail = asyncHandler(async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id))
      throw new AppError("File not found.", 404, "STORAGE_FILE_NOT_FOUND");
    const upload = await this.uploadRepository.findById(req.params.id);
    if (!upload || upload.status !== "UPLOADED" || upload.sourceUrl)
      throw new AppError("File not found.", 404, "STORAGE_FILE_NOT_FOUND");
    const { metadata, ...safe } = safeUpload(upload);
    res.json({ success: true, data: { ...safe, metadata: metadata || null } });
  });

  download = asyncHandler(async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id))
      throw new AppError("File not found.", 404, "STORAGE_FILE_NOT_FOUND");
    const upload = await this.uploadRepository.findById(req.params.id);
    if (!upload || upload.status !== "UPLOADED" || upload.sourceUrl)
      throw new AppError("File not found.", 404, "STORAGE_FILE_NOT_FOUND");
    if (upload.storageProvider === "LOCAL") {
      if (!this.localStorageProvider)
        throw new AppError(
          "Local file download is not configured.",
          501,
          "STORAGE_DOWNLOAD_UNAVAILABLE",
        );
      let filePath;
      try {
        filePath = await this.localStorageProvider.resolveManagedPath(
          upload.storageKey,
        );
      } catch {
        throw new AppError(
          "Stored file is unavailable.",
          404,
          "STORAGE_FILE_NOT_FOUND",
        );
      }
      return res.download(filePath, upload.originalName || "download");
    }
    let url;
    if (upload.storageProvider === "CLOUDINARY" && upload.storageKey) {
      url =
        upload.purpose === UploadPurpose.KNOWLEDGE_FILE
          ? this.storageProvider.getPrivateDownloadUrl(
              upload.storageKey,
              upload.originalName,
              this.storageProvider.getResourceType(upload),
            )
          : this.storageProvider.getDownloadUrl(upload.storageKey);
    }
    let allowedCloudinaryUrl = false;
    try {
      const parsed = url ? new URL(url) : null;
      allowedCloudinaryUrl =
        parsed?.protocol === "https:" &&
        (parsed.hostname === "cloudinary.com" ||
          parsed.hostname.endsWith(".cloudinary.com"));
    } catch {}
    if (!allowedCloudinaryUrl) {
      throw new AppError(
        "This stored file cannot be downloaded through the configured provider.",
        501,
        "STORAGE_DOWNLOAD_UNAVAILABLE",
      );
    }
    res.json({ success: true, data: { url } });
  });

  deleteFile = asyncHandler(async (req, res) => {
    if (!UUID_PATTERN.test(req.params.id))
      throw new AppError("File not found.", 404, "STORAGE_FILE_NOT_FOUND");
    const upload = await this.uploadRepository.findById(req.params.id);
    if (!upload || upload.status !== "UPLOADED" || upload.sourceUrl)
      throw new AppError("File not found.", 404, "STORAGE_FILE_NOT_FOUND");
    if (!upload.storageProvider || !upload.storageKey)
      throw new AppError(
        "Stored object cannot be safely resolved.",
        409,
        "STORAGE_OBJECT_UNRESOLVED",
      );
    if (upload.storageProvider === "LOCAL") {
      if (!this.localStorageProvider)
        throw new AppError(
          "Local file deletion is not configured.",
          501,
          "STORAGE_DELETE_UNAVAILABLE",
        );
      try {
        await this.localStorageProvider.delete(upload.storageKey);
      } catch {
        throw new AppError(
          "Stored file could not be deleted safely.",
          409,
          "STORAGE_DELETE_FAILED",
        );
      }
    } else if (upload.storageProvider === "CLOUDINARY") {
      await this.storageProvider.delete(
        upload.storageKey,
        upload.purpose,
        this.storageProvider.getResourceType(upload),
      );
    } else {
      throw new AppError(
        "Stored object provider is not supported.",
        409,
        "STORAGE_PROVIDER_UNSUPPORTED",
      );
    }
    await this.uploadRepository.deleteManaged(upload.id);
    res.json({ success: true, message: "File deleted." });
  });

  uploadFile = asyncHandler(async (req, res) => {
    const organizationId = String(req.body.organizationId || "").trim();
    if (!UUID_PATTERN.test(organizationId))
      throw new AppError(
        "Choose an organization for this upload.",
        400,
        "ORGANIZATION_ID_REQUIRED",
      );
    const organization =
      await this.organizationRepository.findById(organizationId);
    if (!organization)
      throw new AppError(
        "Organization not found.",
        404,
        "ORGANIZATION_NOT_FOUND",
      );
    const upload = await this.uploadFileUseCase.execute({
      userId: req.user.id,
      purpose: UploadPurpose.WEBSITE_MEDIA,
      organizationId,
      file: req.file,
      metadata: { uploadedFrom: "PLATFORM_STORAGE" },
    });
    res.status(201).json({ success: true, data: safeUpload(upload) });
  });

  settings = asyncHandler(async (_req, res) => {
    res.json({
      success: true,
      data: {
        provider:
          process.env.CLOUDINARY_CLOUD_NAME &&
          process.env.CLOUDINARY_API_KEY &&
          process.env.CLOUDINARY_API_SECRET
            ? "Cloudinary"
            : "Cloudinary (credentials not configured)",
        uploadLimitBytes: UploadRules.maxFileSize,
        allowedMimeTypes: UploadRules.allowedMimeTypes,
        backupManagement: "host-restic",
        backupsManagedInApplication: false,
      },
    });
  });

  backups = asyncHandler(async (_req, res) => {
    res.json({
      success: true,
      data: {
        items: [],
        management: "host-restic",
        available: false,
        message:
          "Database backups are stored in the encrypted host Restic repository. This deployment has no application backup index or remote Restic control API.",
      },
    });
  });
}

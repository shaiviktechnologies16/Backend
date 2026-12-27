import { asyncHandler } from "../../../../common/utils/asyncHandler.js";
import { AppError } from "../../../../common/errors/AppError.js";
import { UploadPurpose } from "../../domain/constants/upload-purpose.js";

export class UploadController {
  constructor({
    uploadFileUseCase,
    uploadLinkUseCase,
    getUploadsByPurposeUseCase,
    storageProvider,
  }) {
    this.uploadFileUseCase = uploadFileUseCase;
    this.uploadLinkUseCase = uploadLinkUseCase;
    this.getUploadsByPurposeUseCase = getUploadsByPurposeUseCase;
    this.storageProvider = storageProvider;
  }

  listByPurpose = asyncHandler(async (req, res) => {
    const { purpose } = req.query;
    const userId = req.user?.id || null;
    const limit = parseInt(req.query.limit, 10) || 50;
    const offset = parseInt(req.query.offset, 10) || 0;

    const result = await this.getUploadsByPurposeUseCase.execute({
      purpose,
      userId,
      limit,
      offset,
    });

    const uploads = await Promise.all(
      result.uploads.map(async (upload) => {
        if (
          upload.purpose === UploadPurpose.KNOWLEDGE_FILE &&
          upload.storageProvider === "CLOUDINARY" &&
          this.storageProvider?.getPrivateDownloadUrl
        ) {
          return {
            ...upload,
            storageUrl: this.storageProvider.getPrivateDownloadUrl(
              upload.storageKey,
              upload.originalName,
              this.storageProvider.getResourceType(upload),
            ),
          };
        }
        return upload;
      }),
    );

    return res.json({
      success: true,
      message: "Uploads retrieved successfully.",
      data: uploads,
      meta: {
        total: result.total,
        limit,
        offset,
      },
    });
  });

  upload = asyncHandler(async (req, res) => {
    const { purpose, sourceUrl = null, metadata = null } = req.body;
    const perms = Array.isArray(req.uploadPermissions)
      ? req.uploadPermissions
      : [];
    if (perms.length > 0) {
      const allowed =
        purpose === UploadPurpose.AGENT_LOGO
          ? perms.includes("agents.create") ||
            perms.includes("agents.update") ||
            perms.includes("knowledge.create")
          : perms.includes("knowledge.create");
      if (!allowed) {
        throw new AppError("Permission denied.", 403, "PERMISSION_DENIED");
      }
    }

    const organizationId = req.context?.organization?.id || null;

    const projectId = req.context?.project?.id || null;

    if (purpose === UploadPurpose.KNOWLEDGE_LINK) {
      const upload = await this.uploadLinkUseCase.execute({
        userId: req.user.id,
        organizationId,
        projectId,
        sourceUrl,
        metadata,
      });

      return res.status(201).json({
        success: true,
        message: "Link uploaded successfully.",
        data: upload,
      });
    }

    const upload = await this.uploadFileUseCase.execute({
      userId: req.user.id,
      purpose,
      organizationId,
      projectId,
      file: req.file,
      metadata,
    });

    return res.status(201).json({
      success: true,
      message: "File uploaded successfully.",
      data: upload,
    });
  });
}

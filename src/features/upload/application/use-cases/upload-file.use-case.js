import { Upload } from "../../domain/entities/upload.entity.js";
import { UploadStatus } from "../../domain/constants/upload-status.js";
import path from "path";

const imageExtensionForMimeType = (mimeType) =>
  ({
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "image/avif": ".avif",
    "image/bmp": ".bmp",
    "image/tiff": ".tif",
    "image/x-icon": ".ico",
  })[mimeType] || ".img";

const ALLOWED_IMAGE_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".avif",
  ".bmp",
  ".tif",
  ".tiff",
  ".ico",
]);

export const createSerializedImageName = (serial, originalName, mimeType) => {
  const suppliedExtension = path.extname(originalName || "").toLowerCase();
  const extension = ALLOWED_IMAGE_EXTENSIONS.has(suppliedExtension)
    ? suppliedExtension
    : imageExtensionForMimeType(mimeType);
  return `${serial}${extension}`;
};

export class UploadFileUseCase {
  constructor({ uploadRepository, storageProvider, uploadValidator }) {
    this.uploadRepository = uploadRepository;
    this.storageProvider = storageProvider;
    this.uploadValidator = uploadValidator;
  }

  async execute({
    userId,
    purpose,
    organizationId = null,
    projectId = null,
    file,
    metadata = null,
  }) {
    console.log("[VideoUpload] before upload validation");
    this.uploadValidator.validatePurpose(purpose);

    this.uploadValidator.validateContext({
      purpose,
      organizationId,
      projectId,
    });

    console.log("UPLOAD FILE DEBUG:", {
      mimeType: file?.mimetype,
      size: file?.size,
    });

    this.uploadValidator.validateFile(file);
    console.log("[VideoUpload] after upload validation");

    const originalName = file.mimetype?.startsWith("image/")
      ? createSerializedImageName(
          await this.uploadRepository.nextImageSerial(),
          file.originalname,
          file.mimetype,
        )
      : file.originalname;

    console.log("[VideoUpload] before storage upload");
    const storedFile = await this.storageProvider.upload({
      buffer: file.buffer,
      originalName,
      mimeType: file.mimetype,
      size: file.size,
      purpose,
      userId,
      organizationId,
      projectId,
    });
    console.log("[VideoUpload] after storage upload", { key: storedFile?.key });

    const upload = new Upload({
      purpose,
      uploadedBy: userId,
      organizationId,
      projectId,
      originalName,
      mimeType: file.mimetype,
      size: file.size,
      storageProvider: storedFile.provider,
      storageKey: storedFile.key,
      storageUrl: storedFile.url,
      status: UploadStatus.UPLOADED,
      metadata,
    });

    console.log("[VideoUpload] before repository save");
    const createdUpload = await this.uploadRepository.create(upload);
    console.log("[VideoUpload] after repository save / upload completed");

    return createdUpload;
  }
}

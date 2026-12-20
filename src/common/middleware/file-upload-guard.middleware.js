import path from "path";
import sharp from "sharp";
import { UploadRules } from "../../features/upload/domain/constants/upload-rules.js";

const dangerousFileExtensionsBlacklist = new Set([
  "php",
  "phtml",
  "php3",
  "php4",
  "php5",
  "phps",
  "exe",
  "dll",
  "bat",
  "cmd",
  "sh",
  "bash",
  "js",
  "cjs",
  "mjs",
  "vbs",
  "jar",
  "py",
  "pl",
  "cgi",
  "asp",
  "aspx",
  "jsp",
  "htaccess",
  "svg",
  "html",
  "htm",
  "xhtml",
]);

export const sanitizeUploadedFilename = (originalFilenameString) => {
  if (!originalFilenameString || typeof originalFilenameString !== "string") {
    return `upload_${Date.now()}`;
  }

  const filenameWithoutNullBytes = originalFilenameString.replace(/\0/g, "");

  const normalizedSeparatorsFilename = filenameWithoutNullBytes.replace(
    /\\/g,
    "/",
  );

  const baseFilenameOnly = path.basename(normalizedSeparatorsFilename);

  const strippedPathTraversalFilename = baseFilenameOnly.replace(
    /(\.\.[/\\])+/g,
    "",
  );

  const fileExtensionMatch = strippedPathTraversalFilename.match(/\.([^.]+)$/);
  const fileExtensionName = fileExtensionMatch ? fileExtensionMatch[1] : "";
  const nameWithoutExtension = fileExtensionMatch
    ? strippedPathTraversalFilename.slice(
        0,
        strippedPathTraversalFilename.length - fileExtensionName.length - 1,
      )
    : strippedPathTraversalFilename;

  const sanitizedBaseName = nameWithoutExtension
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_");

  const sanitizedExtensionName = fileExtensionName
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();

  if (!sanitizedExtensionName) {
    return sanitizedBaseName || `upload_${Date.now()}`;
  }

  return `${sanitizedBaseName}.${sanitizedExtensionName}`;
};

export const detectDangerousDoubleExtension = (originalFilenameString) => {
  if (!originalFilenameString || typeof originalFilenameString !== "string") {
    return false;
  }

  const normalizedFilenameLower = originalFilenameString.toLowerCase();
  const filenamePartsList = normalizedFilenameLower.split(".");

  if (filenamePartsList.length < 3) {
    const singleExtension = filenamePartsList[filenamePartsList.length - 1];
    if (dangerousFileExtensionsBlacklist.has(singleExtension)) {
      return true;
    }
    return false;
  }

  for (let index = 1; index < filenamePartsList.length; index += 1) {
    const currentExtensionPart = filenamePartsList[index];
    if (dangerousFileExtensionsBlacklist.has(currentExtensionPart)) {
      return true;
    }
  }

  return false;
};

export const validateUploadedFileMimeType = (mimeTypeString) => {
  if (!mimeTypeString || typeof mimeTypeString !== "string") {
    return false;
  }

  const normalizedMimeType = mimeTypeString.toLowerCase().trim();

  if (normalizedMimeType === "application/octet-stream") {
    return false;
  }

  return UploadRules.allowedMimeTypes.includes(normalizedMimeType);
};

export const validateUploadedFileContent = (fileBuffer, mimeTypeString) => {
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) return false;
  const mimeType = String(mimeTypeString || "")
    .toLowerCase()
    .trim();
  const startsWith = (...bytes) =>
    bytes.every((byte, index) => fileBuffer[index] === byte);
  const hasAsciiAt = (text, offset = 0) =>
    fileBuffer.subarray(offset, offset + text.length).toString("ascii") ===
    text;
  const containsAscii = (text) =>
    fileBuffer.includes(Buffer.from(text, "ascii"));

  if (mimeType === "image/jpeg") return startsWith(0xff, 0xd8, 0xff);
  if (mimeType === "image/png") {
    return startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  }
  if (mimeType === "image/webp") {
    return hasAsciiAt("RIFF") && hasAsciiAt("WEBP", 8);
  }
  if (mimeType === "image/gif") {
    return hasAsciiAt("GIF87a") || hasAsciiAt("GIF89a");
  }
  if (mimeType === "application/pdf") return hasAsciiAt("%PDF-");
  if (
    mimeType === "audio/wav" ||
    mimeType === "audio/x-wav" ||
    mimeType === "audio/wave"
  ) {
    return hasAsciiAt("RIFF") && hasAsciiAt("WAVE", 8);
  }
  if (mimeType === "audio/mpeg" || mimeType === "audio/mp3") {
    return (
      hasAsciiAt("ID3") ||
      (fileBuffer[0] === 0xff && (fileBuffer[1] & 0xe0) === 0xe0)
    );
  }
  if (mimeType === "audio/aac") {
    return fileBuffer[0] === 0xff && (fileBuffer[1] & 0xf6) === 0xf0;
  }
  if (mimeType === "audio/ogg") return hasAsciiAt("OggS");
  if (mimeType === "audio/webm") return startsWith(0x1a, 0x45, 0xdf, 0xa3);
  if (mimeType === "audio/flac") return hasAsciiAt("fLaC");
  if (
    mimeType === "audio/m4a" ||
    mimeType === "audio/x-m4a" ||
    mimeType === "audio/mp4"
  ) {
    return hasAsciiAt("ftyp", 4);
  }

  const isZip = startsWith(0x50, 0x4b, 0x03, 0x04);
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return (
      isZip && containsAscii("word/") && containsAscii("[Content_Types].xml")
    );
  }
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    return (
      isZip && containsAscii("xl/") && containsAscii("[Content_Types].xml")
    );
  }
  if (
    mimeType ===
    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return (
      isZip && containsAscii("ppt/") && containsAscii("[Content_Types].xml")
    );
  }
  if (
    mimeType === "application/msword" ||
    mimeType === "application/vnd.ms-excel" ||
    mimeType === "application/vnd.ms-powerpoint"
  ) {
    return startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
  }

  if (mimeType === "text/plain" || mimeType === "text/csv") {
    if (fileBuffer.includes(0)) return false;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(fileBuffer);
      return true;
    } catch {
      return false;
    }
  }

  return false;
};

export const optimizeUploadedImageBufferToUnderFiveMegabytes = async (
  fileBuffer,
  mimeTypeString,
) => {
  if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
    return fileBuffer;
  }

  const maximumAllowedBufferByteSize = 5 * 1024 * 1024;
  const isImageMimeType = mimeTypeString.startsWith("image/");

  if (!isImageMimeType) {
    return fileBuffer;
  }

  try {
    let processedBufferResult = fileBuffer;
    const sharpImageInstance = sharp(fileBuffer);
    const imageMetadataDetails = await sharpImageInstance.metadata();

    if (
      processedBufferResult.length > maximumAllowedBufferByteSize ||
      imageMetadataDetails.width > 2048 ||
      imageMetadataDetails.height > 2048
    ) {
      processedBufferResult = await sharpImageInstance
        .resize({
          width: 2048,
          height: 2048,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality: 80, progressive: true })
        .toBuffer();
    }

    return processedBufferResult;
  } catch (imageOptimizationError) {
    return fileBuffer;
  }
};

export const createMulterFileUploadFilter = () => {
  return (request, file, callback) => {
    if (!file) {
      return callback(null, true);
    }

    const isValidMimeType = validateUploadedFileMimeType(file.mimetype);
    if (!isValidMimeType) {
      const unsupportedTypeError = new Error("UNSUPPORTED_FILE_TYPE");
      unsupportedTypeError.code = "UNSUPPORTED_FILE_TYPE";
      return callback(unsupportedTypeError, false);
    }

    const isDoubleExtensionDangerous = detectDangerousDoubleExtension(
      file.originalname,
    );
    if (isDoubleExtensionDangerous) {
      const dangerousExtensionError = new Error(
        "DANGEROUS_FILE_EXTENSION_DETECTED",
      );
      dangerousExtensionError.code = "DANGEROUS_FILE_EXTENSION_DETECTED";
      return callback(dangerousExtensionError, false);
    }

    file.originalname = sanitizeUploadedFilename(file.originalname);
    return callback(null, true);
  };
};

export const fileUploadGuardMiddleware = async (request, response, next) => {
  try {
    if (request.file) {
      const isDoubleExtensionDangerous = detectDangerousDoubleExtension(
        request.file.originalname,
      );
      if (isDoubleExtensionDangerous) {
        return response.status(400).json({
          success: false,
          error: {
            code: "DANGEROUS_FILE_EXTENSION_DETECTED",
            message: "Uploaded file contains dangerous file extension.",
          },
        });
      }

      request.file.originalname = sanitizeUploadedFilename(
        request.file.originalname,
      );

      if (
        request.file.buffer &&
        request.file.mimetype &&
        request.file.mimetype.startsWith("image/")
      ) {
        const optimizedBufferResult =
          await optimizeUploadedImageBufferToUnderFiveMegabytes(
            request.file.buffer,
            request.file.mimetype,
          );
        const imageWasReencoded = optimizedBufferResult !== request.file.buffer;
        request.file.buffer = optimizedBufferResult;
        request.file.size = optimizedBufferResult.length;
        if (imageWasReencoded) {
          request.file.mimetype = "image/jpeg";
          request.file.originalname = `${path.parse(request.file.originalname).name}.jpg`;
        }
      }
    }

    next();
  } catch (error) {
    next(error);
  }
};

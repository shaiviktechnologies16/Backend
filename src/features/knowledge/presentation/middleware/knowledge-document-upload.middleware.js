import multer from "multer";
import { createMulterFileUploadFilter } from "../../../../common/middleware/file-upload-guard.middleware.js";

const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: createMulterFileUploadFilter(),
}).single("file");

export function uploadKnowledgeDocument(request, response, next) {
  parser(request, response, (error) => {
    if (error) {
      const isSizeError = error.code === "LIMIT_FILE_SIZE";
      return response.status(isSizeError ? 413 : 400).json({
        success: false,
        error: {
          code: isSizeError
            ? "KNOWLEDGE_DOCUMENT_TOO_LARGE"
            : error.code || "KNOWLEDGE_DOCUMENT_UPLOAD_FAILED",
          message: isSizeError
            ? "Knowledge document size exceeds the 5 MB limit."
            : "Choose a valid PDF, DOCX, or TXT document.",
        },
      });
    }

    next();
  });
}

import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { AppError } from "../../../../common/errors/AppError.js";
import { validateUploadedFileContent } from "../../../../common/middleware/file-upload-guard.middleware.js";

export const MAX_KNOWLEDGE_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const MAX_KNOWLEDGE_DOCUMENT_CHARACTERS = 250_000;

const DOCUMENT_TYPES = Object.freeze({
  ".txt": "text/plain",
  ".pdf": "application/pdf",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

export class KnowledgeDocumentExtractionService {
  async extract(file) {
    if (!file?.buffer || !Buffer.isBuffer(file.buffer) || !file.buffer.length) {
      throw new AppError(
        "Choose a non-empty PDF, DOCX, or TXT document.",
        400,
        "KNOWLEDGE_DOCUMENT_REQUIRED",
      );
    }

    const documentSize = Math.max(
      file.buffer.length,
      Number.isFinite(file.size) ? file.size : 0,
    );
    if (documentSize > MAX_KNOWLEDGE_DOCUMENT_BYTES) {
      throw new AppError(
        "Knowledge document size exceeds the 5 MB limit.",
        413,
        "KNOWLEDGE_DOCUMENT_TOO_LARGE",
      );
    }

    const extension = getFileExtension(file.originalname);
    const expectedMimeType = DOCUMENT_TYPES[extension];
    if (!expectedMimeType || file.mimetype !== expectedMimeType) {
      throw new AppError(
        "Only valid PDF, DOCX, and UTF-8 TXT documents are supported.",
        415,
        "KNOWLEDGE_DOCUMENT_TYPE_UNSUPPORTED",
      );
    }

    if (!validateUploadedFileContent(file.buffer, file.mimetype)) {
      throw new AppError(
        "The document does not match its file type or is invalid.",
        400,
        "KNOWLEDGE_DOCUMENT_INVALID",
      );
    }

    if (extension === ".docx") validateDocxArchive(file.buffer);

    let extractedText;
    try {
      if (extension === ".txt") {
        extractedText = new TextDecoder("utf-8", { fatal: true }).decode(
          file.buffer,
        );
      } else if (extension === ".docx") {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        extractedText = result.value;
      } else {
        const parser = new PDFParse({ data: file.buffer });
        try {
          const result = await parser.getText();
          extractedText = result.text;
        } finally {
          await parser.destroy().catch(() => {});
        }
      }
    } catch {
      throw new AppError(
        "Unable to extract text from this document. Check the file and try again.",
        400,
        "KNOWLEDGE_DOCUMENT_EXTRACTION_FAILED",
      );
    }

    const content = normalizeExtractedText(extractedText);
    if (!content) {
      throw new AppError(
        "The document contains no extractable text. Scanned PDFs need OCR before upload.",
        422,
        "KNOWLEDGE_DOCUMENT_TEXT_EMPTY",
      );
    }

    if (content.length > MAX_KNOWLEDGE_DOCUMENT_CHARACTERS) {
      throw new AppError(
        "Extracted document text exceeds the 250,000 character limit.",
        413,
        "KNOWLEDGE_DOCUMENT_TEXT_TOO_LARGE",
      );
    }

    return content;
  }
}

function validateDocxArchive(buffer) {
  const minimumEndRecordLength = 22;
  const searchStart = Math.max(0, buffer.length - 65_557);
  let endRecordOffset = -1;

  for (let offset = buffer.length - minimumEndRecordLength; offset >= searchStart; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      endRecordOffset = offset;
      break;
    }
  }

  if (endRecordOffset < 0) throw invalidDocxArchive();

  const entryCount = buffer.readUInt16LE(endRecordOffset + 10);
  const centralDirectorySize = buffer.readUInt32LE(endRecordOffset + 12);
  let offset = buffer.readUInt32LE(endRecordOffset + 16);
  const centralDirectoryEnd = offset + centralDirectorySize;

  if (
    entryCount > 2_000 ||
    centralDirectoryEnd > endRecordOffset ||
    centralDirectoryEnd > buffer.length
  ) {
    throw invalidDocxArchive();
  }

  let totalExpandedBytes = 0;
  let foundDocumentXml = false;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > centralDirectoryEnd || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw invalidDocxArchive();
    }

    const compressedSize = buffer.readUInt32LE(offset + 20);
    const expandedSize = buffer.readUInt32LE(offset + 24);
    const filenameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const recordLength = 46 + filenameLength + extraLength + commentLength;

    if (offset + recordLength > centralDirectoryEnd) throw invalidDocxArchive();

    const filename = buffer
      .subarray(offset + 46, offset + 46 + filenameLength)
      .toString("utf8");
    totalExpandedBytes += expandedSize;
    if (filename === "word/document.xml") foundDocumentXml = true;
    if (
      totalExpandedBytes > 25 * 1024 * 1024 ||
      (expandedSize > 1_000_000 &&
        (!compressedSize || expandedSize / compressedSize > 200))
    ) {
      throw new AppError(
        "DOCX archive expands beyond the supported processing limit.",
        413,
        "KNOWLEDGE_DOCUMENT_ARCHIVE_TOO_LARGE",
      );
    }

    offset += recordLength;
  }

  if (!foundDocumentXml) throw invalidDocxArchive();
}

function invalidDocxArchive() {
  return new AppError(
    "The DOCX archive is invalid or incomplete.",
    400,
    "KNOWLEDGE_DOCUMENT_INVALID",
  );
}

function getFileExtension(filename) {
  const match = typeof filename === "string" && filename.match(/\.[^.]+$/);
  return match ? match[0].toLowerCase() : "";
}

function normalizeExtractedText(value) {
  if (typeof value !== "string") return "";
  return value
    .replaceAll(String.fromCharCode(0), "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

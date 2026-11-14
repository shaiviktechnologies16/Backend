import test from "node:test";
import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import { KnowledgeDocumentExtractionService } from "./knowledge-document-extraction.service.js";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function makePdf(text) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument();
    const parts = [];
    document.on("data", (part) => parts.push(part));
    document.on("end", () => resolve(Buffer.concat(parts)));
    document.on("error", reject);
    document.text(text);
    document.end();
  });
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeStoredZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [filename, text] of Object.entries(entries)) {
    const name = Buffer.from(filename);
    const data = Buffer.from(text);
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function makeDocx(text) {
  const escapedText = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  return makeStoredZip({
    "[Content_Types].xml":
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels":
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml":
      `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${escapedText}</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`,
  });
}

test("extracts validated UTF-8 TXT content", async () => {
  const service = new KnowledgeDocumentExtractionService();
  const content = await service.extract({
    originalname: "support.txt",
    mimetype: "text/plain",
    buffer: Buffer.from("Support hours: Monday to Friday.", "utf8"),
    size: 32,
  });

  assert.equal(content, "Support hours: Monday to Friday.");
});

test("extracts PDF text on the server", async () => {
  const service = new KnowledgeDocumentExtractionService();
  const buffer = await makePdf("PDF support guide text.");
  const content = await service.extract({
    originalname: "support.pdf",
    mimetype: "application/pdf",
    buffer,
    size: buffer.length,
  });

  assert.match(content, /PDF support guide text/);
});

test("extracts DOCX text on the server", async () => {
  const service = new KnowledgeDocumentExtractionService();
  const buffer = makeDocx("DOCX support guide text.");
  const content = await service.extract({
    originalname: "support.docx",
    mimetype: DOCX_MIME,
    buffer,
    size: buffer.length,
  });

  assert.match(content, /DOCX support guide text\./);
});

test("rejects invalid file signatures and empty extracted content", async () => {
  const service = new KnowledgeDocumentExtractionService();
  await assert.rejects(
    service.extract({
      originalname: "fake.pdf",
      mimetype: "application/pdf",
      buffer: Buffer.from("not a PDF"),
      size: 9,
    }),
    (error) => error.errorCode === "KNOWLEDGE_DOCUMENT_INVALID",
  );

  await assert.rejects(
    service.extract({
      originalname: "empty.txt",
      mimetype: "text/plain",
      buffer: Buffer.from("   \n"),
      size: 4,
    }),
    (error) => error.errorCode === "KNOWLEDGE_DOCUMENT_TEXT_EMPTY",
  );

  await assert.rejects(
    service.extract({
      originalname: "large.txt",
      mimetype: "text/plain",
      buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 0x61),
      size: 5 * 1024 * 1024 + 1,
    }),
    (error) => error.errorCode === "KNOWLEDGE_DOCUMENT_TOO_LARGE",
  );

  const invalidDocx = Buffer.from(
    "PK\x03\x04word/[Content_Types].xml invalid archive",
    "binary",
  );
  await assert.rejects(
    service.extract({
      originalname: "invalid.docx",
      mimetype: DOCX_MIME,
      buffer: invalidDocx,
      size: invalidDocx.length,
    }),
    (error) => error.errorCode === "KNOWLEDGE_DOCUMENT_INVALID",
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  createSerializedImageName,
  UploadFileUseCase,
} from "./upload-file.use-case.js";

test("serialized image names use the global number and ignore uploaded names", () => {
  assert.equal(
    createSerializedImageName(
      "1000000000",
      "private-client-photo.PNG",
      "image/png",
    ),
    "1000000000.png",
  );
  assert.equal(
    createSerializedImageName("1000000001", "photo", "image/jpeg"),
    "1000000001.jpg",
  );
});

test("image uploads store the generated name while non-images keep their name", async () => {
  const serials = ["1000000000", "1000000001"];
  const storedNames = [];
  const records = [];
  const useCase = new UploadFileUseCase({
    uploadRepository: {
      nextImageSerial: async () => serials.shift(),
      create: async (upload) => {
        records.push(upload);
        return upload;
      },
    },
    uploadValidator: {
      validatePurpose() {},
      validateContext() {},
      validateFile() {},
    },
    storageProvider: {
      upload: async ({ originalName }) => {
        storedNames.push(originalName);
        return {
          provider: "LOCAL",
          key: "/uploads/test",
          url: "/uploads/test",
        };
      },
    },
  });

  const base = {
    userId: "user-id",
    purpose: "WEBSITE_MEDIA",
    organizationId: "org-id",
    file: { buffer: Buffer.from("data"), size: 4 },
  };
  await useCase.execute({
    ...base,
    file: {
      ...base.file,
      originalname: "secret-customer-name.png",
      mimetype: "image/png",
    },
  });
  await useCase.execute({
    ...base,
    file: {
      ...base.file,
      originalname: "annual-report.pdf",
      mimetype: "application/pdf",
    },
  });

  assert.deepEqual(storedNames, ["1000000000.png", "annual-report.pdf"]);
  assert.equal(records[0].originalName, "1000000000.png");
  assert.equal(records[1].originalName, "annual-report.pdf");
});

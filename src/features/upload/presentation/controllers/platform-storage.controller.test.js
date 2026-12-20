import test from "node:test";
import assert from "node:assert/strict";
import { PlatformStorageController } from "./platform-storage.controller.js";

test("storage file listing bounds pagination and forwards filters", async () => {
  let received;
  const controller = new PlatformStorageController({
    uploadRepository: {
      listManaged: async (query) => {
        received = query;
        return {
          items: [
            {
              id: "file-1",
              storageProvider: "LOCAL",
              storageKey: "/private/path",
            },
          ],
          total: 28,
        };
      },
    },
    storageProvider: {},
  });
  let payload;
  await controller.listFiles(
    {
      query: {
        page: "3",
        limit: "500",
        search: "  logo  ",
        kind: "images",
        organizationId: "11111111-1111-4111-8111-111111111111",
      },
    },
    {
      json: (value) => {
        payload = value;
      },
    },
    (error) => {
      throw error;
    },
  );
  assert.deepEqual(received, {
    page: 3,
    limit: 100,
    search: "logo",
    kind: "images",
    organizationId: "11111111-1111-4111-8111-111111111111",
    dateFrom: null,
    dateToExclusive: null,
  });
  assert.equal(payload.meta.totalPages, 1);
  assert.equal(payload.data[0].storageKey, null);
});

test("storage detail does not return host paths for local files", async () => {
  const controller = new PlatformStorageController({
    uploadRepository: {
      findById: async () => ({
        id: "11111111-1111-4111-8111-111111111111",
        status: "UPLOADED",
        sourceUrl: null,
        storageProvider: "LOCAL",
        storageKey: "/srv/app/uploads/private.png",
        metadata: null,
      }),
    },
    storageProvider: {},
  });
  let payload;
  await controller.detail(
    { params: { id: "11111111-1111-4111-8111-111111111111" } },
    {
      json: (value) => {
        payload = value;
      },
    },
    (error) => {
      throw error;
    },
  );
  assert.equal(payload.data.storageKey, null);
});

test("storage deletion uses the resource type from the stored provider URL", async () => {
  let deleted;
  let databaseDeleteId;
  const id = "11111111-1111-4111-8111-111111111111";
  const controller = new PlatformStorageController({
    uploadRepository: {
      findById: async () => ({
        id,
        status: "UPLOADED",
        sourceUrl: null,
        storageProvider: "CLOUDINARY",
        purpose: "WEBSITE_MEDIA",
        storageKey: "shaivik-ai/WEBSITE_MEDIA/org/hero",
        storageUrl:
          "https://res.cloudinary.com/example/image/upload/v1/hero.png",
        mimeType: "image/png",
      }),
      deleteManaged: async (uploadId) => {
        databaseDeleteId = uploadId;
      },
    },
    storageProvider: {
      getResourceType: (upload) =>
        upload.storageUrl.includes("/image/") ? "image" : "raw",
      delete: async (...args) => {
        deleted = args;
      },
    },
  });

  let response;
  await controller.deleteFile(
    { params: { id } },
    {
      json: (value) => {
        response = value;
      },
    },
    (error) => {
      throw error;
    },
  );

  assert.deepEqual(deleted, [
    "shaivik-ai/WEBSITE_MEDIA/org/hero",
    "WEBSITE_MEDIA",
    "image",
  ]);
  assert.equal(databaseDeleteId, id);
  assert.equal(response.success, true);
});

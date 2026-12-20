import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { LocalStorageProvider } from "./local-storage.provider.js";

test("local upload deletion is limited to regular files under the managed root", async (context) => {
  const temp = await fs.mkdtemp(
    path.join(os.tmpdir(), "storage-provider-test-"),
  );
  context.after(() => fs.rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, "uploads");
  await fs.mkdir(root);
  const provider = new LocalStorageProvider();
  provider.basePath = root;
  const managed = path.join(root, "purpose", "image.png");
  await fs.mkdir(path.dirname(managed));
  await fs.writeFile(managed, "image");
  await provider.delete(managed);
  await assert.rejects(fs.access(managed));

  const legacyUpload = path.join(root, "legacy", "image.png");
  await fs.mkdir(path.dirname(legacyUpload), { recursive: true });
  await fs.writeFile(legacyUpload, "legacy image");
  await provider.delete("/uploads/legacy/image.png");
  await assert.rejects(fs.access(legacyUpload));

  const relocatedUpload = path.join(root, "relocated", "image.png");
  await fs.mkdir(path.dirname(relocatedUpload), { recursive: true });
  await fs.writeFile(relocatedUpload, "relocated image");
  await provider.delete(
    path.join(temp, "previous-deployment", "uploads", "relocated", "image.png"),
  );
  await assert.rejects(fs.access(relocatedUpload));

  await assert.doesNotReject(
    provider.delete("/uploads/legacy/already-missing.png"),
  );

  const outside = path.join(temp, "outside.txt");
  await fs.writeFile(outside, "private");
  await assert.rejects(provider.delete(outside));
  await assert.doesNotReject(fs.access(outside));
});

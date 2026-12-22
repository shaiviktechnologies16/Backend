import fs from "fs/promises";
import path from "path";
import { StorageProvider } from "./storage.provider.js";
import { AppError } from "../../../../common/errors/AppError.js";

export class LocalStorageProvider extends StorageProvider {
  constructor() {
    super();

    this.basePath = path.resolve("uploads");
  }

  async upload({ buffer, originalName, purpose }) {
    try {
      await fs.mkdir(this.basePath, {
        recursive: true,
      });

      const safePurpose = String(purpose || "GENERAL")
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .replace(/_+/g, "_") || "GENERAL";
      const safeOriginalName = path
        .basename(String(originalName || "file").replace(/\\/g, "/"))
        .replace(/\0/g, "")
        .replace(/[^a-zA-Z0-9._-]/g, "_") || "file";
      const fileName = `${Date.now()}-${safeOriginalName}`;

      const filePath = path.resolve(this.basePath, safePurpose, fileName);
      this.assertWithinRoot(filePath, this.basePath);

      await fs.mkdir(path.dirname(filePath), {
        recursive: true,
      });

      await fs.writeFile(filePath, buffer);

      return {
        provider: "LOCAL",
        key: filePath,
        url: `/uploads/${safePurpose}/${fileName}`,
      };
    } catch (_error) {
      throw new AppError("File upload failed.", 500, "UPLOAD_FAILED");
    }
  }

  async delete(key) {
    if (!key) return;
    const resolved = this.resolveStorageKey(key);
    this.assertWithinRoot(resolved, this.basePath);

    let root;
    try {
      root = await fs.realpath(this.basePath);
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }

    let realPath;
    try {
      realPath = await fs.realpath(resolved);
    } catch (error) {
      // A stale database record should still be removable when the object has
      // already been removed from local storage.
      if (error.code === "ENOENT") return;
      throw error;
    }

    const relative = path.relative(root, realPath);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(
        "Managed upload path is outside the configured upload root.",
      );
    }
    const stats = await fs.lstat(resolved);
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new Error("Managed upload is not a regular file.");
    }
    await fs.unlink(resolved);
  }

  async resolveManagedPath(key) {
    if (!key) throw new Error("Managed upload key is missing.");
    const root = await fs.realpath(this.basePath);
    const resolved = this.resolveStorageKey(key);
    this.assertWithinRoot(resolved, this.basePath);
    const realPath = await fs.realpath(resolved);
    const relative = path.relative(root, realPath);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(
        "Managed upload path is outside the configured upload root.",
      );
    }
    const stats = await fs.lstat(resolved);
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new Error("Managed upload is not a regular file.");
    }
    return realPath;
  }

  resolveStorageKey(key) {
    const value = String(key).replace(/\\/g, path.sep);
    const root = path.resolve(this.basePath);
    if (value === "/uploads" || value.startsWith("/uploads/")) {
      return path.resolve(
        root,
        value.slice("/uploads".length).replace(/^[/\\]+/, ""),
      );
    }
    if (value === "uploads" || value.startsWith(`uploads${path.sep}`)) {
      return path.resolve(
        root,
        value.slice("uploads".length).replace(/^[/\\]+/, ""),
      );
    }
    if (path.isAbsolute(value)) {
      const uploadsSegment = `${path.sep}uploads${path.sep}`;
      const uploadsIndex = value.lastIndexOf(uploadsSegment);
      if (uploadsIndex >= 0) {
        return path.resolve(
          root,
          value.slice(uploadsIndex + uploadsSegment.length),
        );
      }
    }
    return path.isAbsolute(value)
      ? path.resolve(value)
      : path.resolve(root, value);
  }

  assertWithinRoot(filePath, rootPath) {
    const relative = path.relative(
      path.resolve(rootPath),
      path.resolve(filePath),
    );
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(
        "Managed upload path is outside the configured upload root.",
      );
    }
  }

  async getUrl(key) {
    return key;
  }

  async downloadToTemp(uploadRecord, targetFilePath) {
    const candidates = [];
    if (uploadRecord.storageKey) {
      candidates.push(path.resolve(uploadRecord.storageKey));
      candidates.push(path.resolve(process.cwd(), uploadRecord.storageKey));
    }
    if (uploadRecord.storageUrl) {
      const filename = path.basename(uploadRecord.storageUrl);
      candidates.push(path.resolve(this.basePath, filename));
      candidates.push(
        path.resolve(this.basePath, uploadRecord.purpose || "", filename),
      );
      candidates.push(path.resolve(process.cwd(), "uploads", filename));
      candidates.push(
        path.resolve(
          process.cwd(),
          "uploads",
          uploadRecord.purpose || "",
          filename,
        ),
      );
    }

    for (const candidate of candidates) {
      try {
        this.assertWithinRoot(candidate, this.basePath);
        const stats = await fs.lstat(candidate);
        if (stats.isFile() && !stats.isSymbolicLink() && stats.size > 0) {
          await fs.mkdir(path.dirname(targetFilePath), { recursive: true });
          await fs.copyFile(candidate, targetFilePath);
          return targetFilePath;
        }
      } catch {}
    }

    throw new AppError(
      `File on disk not accessible for upload ${uploadRecord.id}`,
      404,
      "LOCAL_FILE_NOT_ACCESSIBLE",
    );
  }
}

import { v2 as cloudinary } from "cloudinary";
import { AppDataSource } from "../src/database/datasource.js";
import { UploadOrmEntity } from "../src/features/upload/infrastructure/database/upload.orm-entity.js";

const applyChanges = process.argv.includes("--apply");
const BATCH_SIZE = 100;

function getResourceType(upload) {
  const match = upload.storageUrl?.match(/\/(image|video|raw)\/upload\//i);
  if (match) return match[1].toLowerCase();
  if (upload.mimeType?.startsWith("image/") || upload.mimeType === "application/pdf") {
    return "image";
  }
  if (upload.mimeType?.startsWith("audio/") || upload.mimeType?.startsWith("video/")) {
    return "video";
  }
  return "raw";
}

function getDeliveryType(upload) {
  const pathMatch = upload.storageUrl?.match(
    /\/(?:image|video|raw)\/(upload|private|authenticated)\//i,
  );
  if (pathMatch) return pathMatch[1].toLowerCase();

  try {
    const queryType = new URL(upload.storageUrl).searchParams.get("type");
    if (["upload", "private", "authenticated"].includes(queryType)) {
      return queryType;
    }
  } catch {}

  return "upload";
}

async function main() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });

  await AppDataSource.initialize();
  try {
    const uploads = await AppDataSource.getRepository(UploadOrmEntity).find({
      where: {
        purpose: "KNOWLEDGE_FILE",
        storageProvider: "CLOUDINARY",
      },
    });
    const groups = new Map();
    for (const upload of uploads) {
      if (!upload.storageKey) continue;
      const resourceType = getResourceType(upload);
      const deliveryType = getDeliveryType(upload);
      if (deliveryType === "authenticated") continue;
      const groupKey = `${resourceType}:${deliveryType}`;
      const assets = groups.get(groupKey) || [];
      assets.push({ publicId: upload.storageKey, resourceType, deliveryType });
      groups.set(groupKey, assets);
    }

    const fileCount = [...groups.values()].reduce((sum, keys) => sum + keys.length, 0);
    if (!applyChanges) {
      const counts = Object.fromEntries(
        [...groups.entries()].map(([group, assets]) => [group, assets.length]),
      );
      console.log(`Dry run: ${fileCount} existing knowledge files require private access.`, counts);
      console.log("Review the counts, then rerun with --apply to convert those Cloudinary assets to authenticated delivery.");
      return;
    }

    for (const [group, assets] of groups) {
      for (let offset = 0; offset < assets.length; offset += BATCH_SIZE) {
        const batch = assets.slice(offset, offset + BATCH_SIZE);
        for (const { publicId, resourceType, deliveryType } of batch) {
          await cloudinary.uploader.rename(publicId, publicId, {
            resource_type: resourceType,
            type: deliveryType,
            to_type: "authenticated",
            invalidate: true,
          });
        }
        console.log(`Secured ${Math.min(offset + batch.length, assets.length)}/${assets.length} ${group} files.`);
      }
    }

    console.log(`Updated delivery type for ${fileCount} existing knowledge files.`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((error) => {
  console.error("Could not update existing knowledge file access:", error?.message || error);
  process.exitCode = 1;
});

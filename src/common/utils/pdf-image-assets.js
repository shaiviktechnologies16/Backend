import fs from "node:fs";
import sharp from "sharp";

const optimizedImages = new Map();

export function getOptimizedPdfImage(imagePath, maxWidth) {
  if (!imagePath || !fs.existsSync(imagePath)) return Promise.resolve(null);

  const { size, mtimeMs } = fs.statSync(imagePath);
  const cacheKey = `${imagePath}:${maxWidth}:${size}:${mtimeMs}`;
  const cached = optimizedImages.get(cacheKey);
  if (cached) return cached;

  const imagePromise = sharp(imagePath)
    .resize({ width: maxWidth, withoutEnlargement: true })
    .png({ compressionLevel: 9, effort: 10 })
    .toBuffer()
    .catch((error) => {
      optimizedImages.delete(cacheKey);
      throw error;
    });
  optimizedImages.set(cacheKey, imagePromise);
  return imagePromise;
}

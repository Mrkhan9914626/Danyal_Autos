import { mkdirSync, existsSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

/** A CNIC stays readable well below a phone camera's native size. */
export const MAX_EDGE = 1600;
export const JPEG_QUALITY = 82;

export interface StoredImage {
  relativePath: string;
  bytes: number;
}

/**
 * Normalises whatever arrives — JPEG, PNG, HEIC from a phone — into a JPEG of
 * at most 1600px on the long edge, roughly 200 KB. Returns a path relative to
 * the data directory so a restored database resolves on any machine.
 */
export async function storeCnicImage(
  imagesDir: string,
  personId: number,
  input: Buffer,
): Promise<StoredImage> {
  mkdirSync(imagesDir, { recursive: true });

  const filename = `person-${personId}.jpg`;
  const destination = join(imagesDir, filename);

  try {
    await sharp(input)
      .rotate() // honour EXIF orientation from phone cameras
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toFile(destination);
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException)?.code;
    if (code) {
      throw new Error(`Could not save the image (${code}). Check available disk space and try again.`, { cause });
    }
    throw new Error('That file is not a readable image', { cause });
  }

  return { relativePath: `images/${filename}`, bytes: statSync(destination).size };
}

export function resolveImagePath(dataDir: string, relativePath: string): string {
  return join(dataDir, ...relativePath.split('/'));
}

/**
 * Used when a person is deleted, so their photo does not linger in the data
 * directory. A file that is already gone is not an error — the record going
 * away is what matters.
 */
export function deleteStoredImage(dataDir: string, relativePath: string): void {
  rmSync(resolveImagePath(dataDir, relativePath), { force: true });
}

/** A missing image is normal, never an error — the screen shows a placeholder. */
export function imageExists(dataDir: string, relativePath: string | null): boolean {
  if (!relativePath) return false;
  return existsSync(resolveImagePath(dataDir, relativePath));
}

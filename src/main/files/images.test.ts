import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { storeCnicImage, resolveImagePath, imageExists, deleteStoredImage } from './images';

let dataDir: string;
let imagesDir: string;

async function fakePhoto(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 200, b: 200 } },
  })
    .jpeg()
    .toBuffer();
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'showroom-'));
  imagesDir = join(dataDir, 'images');
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('storeCnicImage', () => {
  it('returns a relative path named after the person', async () => {
    const stored = await storeCnicImage(imagesDir, 7, await fakePhoto(800, 600));
    expect(stored.relativePath).toBe('images/person-7.jpg');
  });

  it('creates the images directory if it does not exist', async () => {
    expect(existsSync(imagesDir)).toBe(false);
    await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    expect(existsSync(join(imagesDir, 'person-1.jpg'))).toBe(true);
  });

  it('shrinks a large photo to 1600px on the long edge', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(4000, 3000));
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.width).toBe(1600);
    expect(meta.height).toBe(1200);
  });

  it('leaves a small image at its original size', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.width).toBe(800);
  });

  it('handles a portrait photo', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(3000, 4000));
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.height).toBe(1600);
    expect(meta.width).toBe(1200);
  });

  it('converts a PNG to JPEG', async () => {
    const png = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();

    await storeCnicImage(imagesDir, 1, png);
    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();

    expect(meta.format).toBe('jpeg');
  });

  it('produces a much smaller file than a phone photo', async () => {
    const original = await fakePhoto(4000, 3000);
    const stored = await storeCnicImage(imagesDir, 1, original);

    expect(stored.bytes).toBe(statSync(join(imagesDir, 'person-1.jpg')).size);
    expect(stored.bytes).toBeLessThan(original.length);
  });

  it('overwrites when a scan is retaken', async () => {
    await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    await storeCnicImage(imagesDir, 1, await fakePhoto(1200, 900));

    const meta = await sharp(join(imagesDir, 'person-1.jpg')).metadata();
    expect(meta.width).toBe(1200);
  });

  it('rejects a buffer that is not an image', async () => {
    await expect(
      storeCnicImage(imagesDir, 1, Buffer.from('this is not a picture')),
    ).rejects.toThrow('not a readable image');
  });
});

describe('resolveImagePath and imageExists', () => {
  it('joins a relative path onto the data directory', () => {
    expect(resolveImagePath(dataDir, 'images/person-1.jpg')).toBe(
      join(dataDir, 'images', 'person-1.jpg'),
    );
  });

  it('reports a stored image as present', async () => {
    const stored = await storeCnicImage(imagesDir, 1, await fakePhoto(800, 600));
    expect(imageExists(dataDir, stored.relativePath)).toBe(true);
  });

  it('reports a missing file as absent rather than throwing', () => {
    expect(imageExists(dataDir, 'images/person-99.jpg')).toBe(false);
  });

  it('treats a null path as absent', () => {
    expect(imageExists(dataDir, null)).toBe(false);
  });
});

describe('deleteStoredImage', () => {
  it('removes the stored photo from disk', async () => {
    const stored = await storeCnicImage(imagesDir, 7, await fakePhoto(800, 600));
    expect(imageExists(dataDir, stored.relativePath)).toBe(true);

    deleteStoredImage(dataDir, stored.relativePath);

    expect(imageExists(dataDir, stored.relativePath)).toBe(false);
  });

  it('stays quiet when the file is already gone', () => {
    expect(() => deleteStoredImage(dataDir, 'images/person-99.jpg')).not.toThrow();
  });
});

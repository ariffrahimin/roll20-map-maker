/** Browser image decoder: returns the image size, or null if the bytes aren't a readable image. */
export async function decodeImageSize(bytes: Uint8Array): Promise<{ width: number; height: number } | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  } catch {
    return null;
  }
}

/**
 * Crop the uploaded avatar to a square and fit it into the server's size limit.
 * @param file Picked image.
 * @param side Maximum width and height in pixels.
 * @param maxBytes Maximum encoded image size.
 * @returns A WebP or JPEG data URL.
 */
export async function avatarDataUrl(file: File, side: number, maxBytes: number): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const s = Math.min(side, bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = s
  const crop = Math.min(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, s, s)
  bitmap.close()
  for (const q of [0.9, 0.8, 0.65, 0.5]) {
    let url = canvas.toDataURL('image/webp', q)
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', q)
    if ((url.length - url.indexOf(',') - 1) * 0.75 <= maxBytes) return url
  }
  throw new Error('The picture is too large even after resizing.')
}

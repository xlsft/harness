/** Default height in CSS pixels for every server logo variant. */
export const DEFAULT_LOGO_HEIGHT = 16

const LOGO_SIDE = 192

/** Decode the logo in image mode and return a bounded PNG for the branding API.
 * @param file The selected raster image or SVG.
 * @returns A transparent PNG data URL.
 */
export async function createServerLogo(file: File): Promise<string> {
  const vector = file.type === 'image/svg+xml' || (!file.type && /\.svg$/i.test(file.name))
  const url = URL.createObjectURL(vector ? file.slice(0, file.size, 'image/svg+xml') : file)
  try {
    // SVGs stay in the image decoder. Never attach their markup to the page.
    const image = new Image()
    image.src = url
    await image.decode()
    const side = Math.max(image.naturalWidth, image.naturalHeight)
    if (!side) throw new Error('Missing image dimensions')
    const scale = vector ? LOGO_SIDE / side : Math.min(1, LOGO_SIDE / side)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { createServerLogo } from '~/lib/serverLogo'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('draws a small vector logo at branding resolution and releases the source URL', async () => {
  const file = new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 16"/>'], 'mark.svg')
  const drawImage = vi.fn()
  const release = vi.spyOn(URL, 'revokeObjectURL')
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mark')
  vi.stubGlobal('Image', class {
    naturalWidth = 32
    naturalHeight = 16
    decode = vi.fn().mockResolvedValue(undefined)
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
  const encoded = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==')
  expect(await createServerLogo(file)).toBe('data:image/png;base64,AA==')
  expect(encoded).toHaveBeenCalledWith('image/png')
  expect(drawImage).toHaveBeenCalledWith(expect.objectContaining({ src: 'blob:mark' }), 0, 0, 192, 96)
  expect(release).toHaveBeenCalledWith('blob:mark')
})

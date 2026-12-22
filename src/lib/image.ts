import { supabase } from './supabase'

/** Crops to the target shape, shrinks and re-encodes in the browser. Re-encoding also drops location data. */
async function prepare(file: File, width: number, height: number) {
  if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)) throw new Error('Choose a PNG, JPEG or WebP picture.')
  if (file.size > 20_000_000) throw new Error('Choose a picture under 20 MB.')
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('That picture could not be read.') })
  const scale = Math.max(width / bitmap.width, height / bitmap.height)
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const w = bitmap.width * scale, h = bitmap.height * scale
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h)
  bitmap.close()
  const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.86))
  // Safari cannot write WebP and silently returns PNG, so fall back to JPEG there.
  let blob = await encode('image/webp')
  if (blob?.type !== 'image/webp') blob = await encode('image/jpeg')
  if (!blob) throw new Error('That picture could not be read.')
  return blob
}

export async function uploadPicture(bucket: 'avatars' | 'banners', userId: string, file: File) {
  const blob = await prepare(file, bucket === 'avatars' ? 320 : 1500, bucket === 'avatars' ? 320 : 500)
  const path = `${userId}/${crypto.randomUUID()}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
  if (error) throw new Error('The picture could not be uploaded. Try again.')
  return path
}
export const removePicture = (bucket: 'avatars' | 'banners', path: string | null) => { if (path) void supabase.storage.from(bucket).remove([path]) }

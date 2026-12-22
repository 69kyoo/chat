import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const configured = Boolean(url && key)

export const supabase = createClient(url || 'https://not-configured.supabase.co', key || 'not-configured', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'chat-session' },
})

export class ApiError extends Error { constructor(message: string, readonly code = '', readonly offline = false) { super(message) } }

function toError(e: { message: string; code?: string }): ApiError {
  if (/fetch|network|load failed/i.test(e.message)) return new ApiError('No connection. Check your internet and try again.', 'offline', true)
  // P0001, 42501, 28000 and 54000 come from our own functions and are written for people.
  if (['P0001', '42501', '28000', '54000'].includes(e.code ?? '') && !/permission denied|row-level/.test(e.message)) return new ApiError(e.message, e.code)
  console.error(e)
  return new ApiError('Something went wrong on the server. Try again in a moment.', e.code)
}

export async function rpc<T = void>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw toError(error)
  return data as T
}

export async function read<T>(query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T> {
  const { data, error } = await query
  if (error) throw toError(error)
  return data as T
}

export const pictureUrl = (bucket: 'avatars' | 'banners', path: string | null) => path ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : null

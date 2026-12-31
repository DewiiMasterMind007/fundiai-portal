// Service-role read through PostgREST. SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided to every Edge Function by Supabase.
export function restSelect(path: string): Promise<Response> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  return fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  })
}

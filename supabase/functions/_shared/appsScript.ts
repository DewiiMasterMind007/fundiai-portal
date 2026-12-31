import { json } from './http.ts'

// Apps Script's ContentService always responds with HTTP 200, even when the
// script itself failed internally, so the JSON body has to be checked before a
// "200 OK" is passed through to the frontend.
// deno-lint-ignore no-explicit-any
function relay(status: number, data: any): Response {
  if (data && (data.error || data.success === false)) {
    return json({ error: data.error || 'Apps Script request failed' }, 500)
  }
  return json(data, status)
}

// Forwards only the named query parameters that have a value.
export async function appsScriptGet(query: URLSearchParams, names: string[]) {
  const params = new URLSearchParams()
  for (const name of names) {
    const value = query.get(name)
    if (value) params.set(name, value)
  }
  const response = await fetch(`${Deno.env.get('APPS_SCRIPT_URL')}?${params}`)
  return relay(response.status, await response.json())
}

export async function appsScriptPost(body: unknown) {
  const response = await fetch(Deno.env.get('APPS_SCRIPT_URL')!, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return relay(response.status, await response.json())
}

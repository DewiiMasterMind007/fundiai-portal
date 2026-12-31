import { json, serve } from '../_shared/http.ts'

// Public: <img> and <a> tags cannot send a token, and share links need it.
serve('GET', 'public', async (_req, query) => {
  const fileId = query.get('fileId')
  if (!fileId) return json({ error: 'fileId is required' }, 400)

  const response = await fetch(
    `${Deno.env.get('APPS_SCRIPT_URL')}?action=image&fileId=${encodeURIComponent(fileId)}`,
  )
  const data = await response.json()

  if (!response.ok || !data.success) {
    const error = data?.error || `Image fetch failed with status ${response.status}`
    return json({ error }, response.ok ? 502 : response.status)
  }

  const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0))
  const headers = new Headers({
    'Content-Type': data.mimeType || 'image/png',
    'Cache-Control': 'public, max-age=3600',
  })

  if (query.get('download') === '1') {
    const filename = data.fileName || query.get('name') || 'file'
    headers.set('Content-Disposition', `attachment; filename="${filename}"`)
  }

  return new Response(bytes, { headers })
})

import { json, serve } from '../_shared/http.ts'

serve('POST', 'member', async (req) => {
  const { url } = await req.json()

  const match = url?.match(/\/document\/d\/([a-zA-Z0-9_-]+)/)
  if (!match) return json({ text: null, error: 'Invalid URL' })

  try {
    const docResponse = await fetch(
      `https://docs.google.com/document/d/${match[1]}/export?format=txt`,
    )
    if (!docResponse.ok) {
      return json({
        text: null,
        error: `Failed to fetch document: ${docResponse.status} ${docResponse.statusText}`,
      })
    }
    return json({ text: await docResponse.text() })
  } catch (error) {
    return json({ text: null, error: (error as Error).message })
  }
})

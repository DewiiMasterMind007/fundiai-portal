import { json, serve } from '../_shared/http.ts'
import { restSelect } from '../_shared/rest.ts'

// Public share link: the review id is the only credential.
serve('GET', 'public', async (_req, query) => {
  const id = query.get('id')
  if (!id) return json({ error: 'id is required' }, 400)

  const response = await restSelect(
    `schedule_reviews?id=eq.${encodeURIComponent(id)}&select=*`,
  )
  const data = await response.json()

  if (!response.ok) {
    const error = data?.message || data?.error || JSON.stringify(data)
    return json({ error }, response.status)
  }
  if (!Array.isArray(data) || data.length === 0) {
    return json({ error: 'Review not found' }, 404)
  }
  return json(data[0])
})

import { serve } from '../_shared/http.ts'
import { appsScriptPost } from '../_shared/appsScript.ts'

serve('POST', 'admin', async (req) => {
  const { client_email, request_summary } = await req.json()
  return appsScriptPost({
    type: 'ticket_completed_email',
    client_email,
    request_summary,
  })
})

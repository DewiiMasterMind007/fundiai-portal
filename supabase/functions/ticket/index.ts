import { serve } from '../_shared/http.ts'
import { appsScriptPost } from '../_shared/appsScript.ts'

serve('POST', 'member', async (req) => {
  const { client_email, bot, summary } = await req.json()
  return appsScriptPost({ client_email, bot, summary })
})

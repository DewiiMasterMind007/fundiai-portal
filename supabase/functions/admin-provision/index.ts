import { serve } from '../_shared/http.ts'
import { appsScriptPost } from '../_shared/appsScript.ts'

serve('POST', 'admin', async (req) => {
  const { business_name } = await req.json()
  return appsScriptPost({ type: 'provision_client', business_name })
})

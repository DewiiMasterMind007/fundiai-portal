import { serve } from '../_shared/http.ts'
import { appsScriptPost } from '../_shared/appsScript.ts'

serve('POST', 'admin', async (req) => {
  const { type, sheet_id, tab, row_number, fields } = await req.json()
  return appsScriptPost({ type, sheet_id, tab, row_number, fields })
})

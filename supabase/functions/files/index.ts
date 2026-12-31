import { serve } from '../_shared/http.ts'
import { appsScriptGet } from '../_shared/appsScript.ts'

serve('GET', 'member', (_req, query) =>
  appsScriptGet(query, ['action', 'folderId']),
)

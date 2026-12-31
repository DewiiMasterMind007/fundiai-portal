import { authorize, type Access } from './auth.ts'

// CORS only controls which web pages may read a response. Access control is
// done by authorize(), not by this list.
const ALLOWED_ORIGINS = [
  'https://workspace.fundiai.co.za',
  'https://test-portal.fundiai.co.za',
  'http://localhost:5173',
  'http://localhost:4173',
]

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? ''
  if (!ALLOWED_ORIGINS.includes(origin)) return { Vary: 'Origin' }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

export function serve(
  method: 'GET' | 'POST',
  access: Access,
  run: (req: Request, query: URLSearchParams) => Promise<Response>,
) {
  Deno.serve(async (req) => {
    const cors = corsHeaders(req)
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    let response: Response
    try {
      if (req.method !== method) {
        response = json({ error: 'Method not allowed' }, 405)
      } else {
        response =
          (await authorize(req, access)) ??
          (await run(req, new URL(req.url).searchParams))
      }
    } catch (error) {
      console.error(req.url, error)
      response = json({ error: (error as Error).message }, 500)
    }

    for (const [name, value] of Object.entries(cors)) {
      response.headers.set(name, value)
    }
    return response
  })
}

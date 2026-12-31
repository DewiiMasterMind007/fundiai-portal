import { json } from './http.ts'
import { restSelect } from './rest.ts'

// public: no check (share links, and images loaded by <img>/<a> tags)
// member: signed in AND listed in `clients` or `admins`
// admin:  signed in AND listed in `admins`
//
// A valid session alone is not enough for `member`: if sign-ups are enabled on
// the project, anyone can create a session.
export type Access = 'public' | 'member' | 'admin'

async function isListed(table: 'clients' | 'admins', email: string) {
  const response = await restSelect(
    `${table}?email=eq.${encodeURIComponent(email)}&select=email`,
  )
  if (!response.ok) {
    throw new Error(
      `Failed to verify user: ${response.status} ${response.statusText}`,
    )
  }
  const rows = await response.json()
  return Array.isArray(rows) && rows.length > 0
}

// Returns an error response to send, or null when the request may proceed.
export async function authorize(
  req: Request,
  access: Access,
): Promise<Response | null> {
  if (access === 'public') return null

  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
  if (!token) return json({ error: 'Missing Authorization header' }, 401)

  const userResponse = await fetch(
    `${Deno.env.get('SUPABASE_URL')}/auth/v1/user`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
      },
    },
  )
  if (!userResponse.ok) {
    return json({ error: 'Invalid or expired session' }, 401)
  }

  const email = (await userResponse.json())?.email
  if (!email) return json({ error: 'Invalid or expired session' }, 401)

  const allowed =
    access === 'admin'
      ? await isListed('admins', email)
      : (await isListed('clients', email)) || (await isListed('admins', email))

  return allowed ? null : json({ error: 'Not authorized' }, 403)
}

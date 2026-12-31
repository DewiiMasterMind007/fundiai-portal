import { json, serve } from '../_shared/http.ts'

serve('POST', 'admin', async (req) => {
  const { email } = await req.json()

  // SITE_URL is where the invite link lands. Set it to the test address while
  // testing and back to production at cutover.
  const siteUrl = Deno.env.get('SITE_URL') || 'https://workspace.fundiai.co.za'
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  const response = await fetch(
    `${Deno.env.get('SUPABASE_URL')}/auth/v1/invite?redirect_to=${encodeURIComponent(siteUrl)}`,
    {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email }),
    },
  )

  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    return json({ error: data.msg || data.message || 'Invite failed' }, 500)
  }
  return json({ success: true })
})

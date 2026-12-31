import { json, serve } from '../_shared/http.ts'

serve('POST', 'member', async (req) => {
  const { bot, clientInstructions, fundiFileText, messages } = await req.json()

  const basePrompt =
    bot === 'poppie'
      ? Deno.env.get('POPPIE_SYSTEM_PROMPT')
      : bot === 'chad'
        ? Deno.env.get('CHAD_SYSTEM_PROMPT')
        : ''

  const systemPrompt =
    'CLIENT FUNDI.FILE:\n' +
    fundiFileText +
    '\n\n---\n\nCLIENT-SPECIFIC INSTRUCTIONS FOR THIS BOT:\n' +
    (clientInstructions || '') +
    '\n\n---\n\n' +
    basePrompt

  const openaiResponse = await fetch(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${Deno.env.get('OPENAI_API_KEY')}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        max_tokens: 800,
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
      }),
    },
  )

  const data = await openaiResponse.json()
  if (!openaiResponse.ok) return json(data, 500)

  return json({ reply: data.choices?.[0]?.message?.content ?? '' })
})

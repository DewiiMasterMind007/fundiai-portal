import { getFreshAccessToken } from './getFreshAccessToken'

const FUNCTIONS_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`

// For public endpoints and plain URLs (<img src>, download links).
export function functionUrl(path) {
  return `${FUNCTIONS_URL}/${path}`
}

// fetch() for endpoints that require a signed-in user. Pass `token` when the
// caller already holds the session (e.g. inside an auth state listener).
export async function apiFetch(path, { token, headers, ...options } = {}) {
  const accessToken = token ?? (await getFreshAccessToken())
  return fetch(functionUrl(path), {
    ...options,
    headers: {
      ...headers,
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
    },
  })
}

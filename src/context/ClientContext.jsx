import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { SETTING_PASSWORD_FLAG_KEY } from '../lib/authRecovery'
import { apiFetch } from '../lib/api'

const ClientContext = createContext(undefined)

function isSettingPassword() {
  return sessionStorage.getItem(SETTING_PASSWORD_FLAG_KEY) === 'true'
}

function purgeStaleSupabaseKeys() {
  Object.keys(localStorage)
    .filter((key) => key.startsWith('sb-'))
    .forEach((key) => localStorage.removeItem(key))
}

// Events that hand us a session we should actually (re)load client data
// for. TOKEN_REFRESHED is deliberately NOT included — see the comment
// where it's handled below.
const SESSION_READY_EVENTS = new Set(['SIGNED_IN', 'INITIAL_SESSION'])

const EXPIRY_BUFFER_SECONDS = 10

export function ClientProvider({ children }) {
  const [session, setSession] = useState(null)
  const [client, setClient] = useState(null)
  const [fundiFileText, setFundiFileText] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const loadTokenRef = useRef(0)

  useEffect(() => {
    async function loadClientData(initialSession) {
      const token = ++loadTokenRef.current
      setLoading(true)
      setError(null)

      try {
        let activeSession = initialSession
        const nowSeconds = Date.now() / 1000
        const expiresAt = activeSession.expires_at

        if (!expiresAt || expiresAt - nowSeconds < EXPIRY_BUFFER_SECONDS) {
          const { data: refreshData, error: refreshError } =
            await supabase.auth.refreshSession()

          if (loadTokenRef.current !== token) return

          if (refreshError || !refreshData?.session) {
            throw new Error(
              refreshError?.message ||
                'Your session could not be refreshed.',
            )
          }

          activeSession = refreshData.session
          setSession(activeSession)
        }

        const { data: clientRow, error: clientError } = await supabase
          .from('clients')
          .select('*')
          .eq('email', activeSession.user.email)
          .single()

        if (loadTokenRef.current !== token) return

        if (clientError || !clientRow) {
          throw new Error(clientError?.message ?? 'No client record found')
        }

        setClient(clientRow)

        if (clientRow.fundi_file_url) {
          try {
            const response = await apiFetch('fundifile', {
              token: activeSession.access_token,
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ url: clientRow.fundi_file_url }),
            })
            const data = await response.json()
            if (loadTokenRef.current !== token) return

            if (!response.ok || data.text === null) {
              console.error('Failed to load fundi file:', data.error ?? data)
              setFundiFileText('')
            } else {
              setFundiFileText(data.text)
            }
          } catch (fundiFileError) {
            if (loadTokenRef.current !== token) return
            console.error('Failed to load fundi file:', fundiFileError)
            setFundiFileText('')
          }
        } else {
          setFundiFileText('')
        }
      } catch (err) {
        if (loadTokenRef.current !== token) return
        if (isSettingPassword()) {
          // SetPassword started owning this session after this attempt
          // began — don't sign it out from under that in-progress flow.
          return
        }
        console.error('Failed to load client session:', err)
        setClient(null)
        setFundiFileText('')
        setError('Your session expired. Please log in again.')
        // Fully clear the bad session. The resulting SIGNED_OUT event
        // intentionally does not clear `error` below, so the UI can keep
        // showing the friendly message briefly before redirecting.
        await supabase.auth.signOut()
      } finally {
        if (loadTokenRef.current === token) setLoading(false)
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (isSettingPassword()) {
        // SetPassword owns the session right now — skip the entire
        // client-fetch-and-validate routine for this event and leave it
        // fully undisturbed.
        return
      }

      setSession(newSession)

      if (!newSession) {
        setClient(null)
        setFundiFileText('')
        setLoading(false)
        return
      }

      if (event === 'TOKEN_REFRESHED') {
        // Supabase already successfully refreshed this session — nothing
        // about the client's identity or data changed just because the
        // token rotated, so there's nothing here worth re-fetching.
        // Re-running the full load (and its signOut-on-failure path) on
        // every background refresh used to mean any transient hiccup in
        // that redundant re-fetch — unrelated to whatever the user was
        // actually doing — could force them out of an active session.
        return
      }

      if (SESSION_READY_EVENTS.has(event)) {
        loadClientData(newSession)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  const signOut = async () => {
    // Bump the token first so any load already in flight (e.g. the
    // client-row fetch or fundifile fetch kicked off just before the
    // user hit logout) can't land after this and either repopulate
    // `client`/`session` or hit its own `signOut()`-on-failure path —
    // its `if (loadTokenRef.current !== token) return` guards (in both
    // the try and catch branches) now all short-circuit.
    loadTokenRef.current += 1
    setSession(null)
    setClient(null)
    setFundiFileText('')
    setError(null)
    // Flip this synchronously too, rather than waiting on the SIGNED_OUT
    // auth event to do it — if supabase.auth.signOut() below ends up
    // stuck behind an in-flight request's auth lock (or that request
    // never settles at all), the event may never fire, and AppShell's
    // `if (loading) return <Loading />` would otherwise spin forever
    // instead of falling through to its `!session` redirect.
    setLoading(false)

    let signedOut = false
    const forceRedirectTimer = setTimeout(() => {
      if (signedOut) return
      // Safety net: supabase.auth.signOut() hasn't resolved within a few
      // seconds. Local state above already reflects "logged out", but
      // clear the stored session token too and hard-navigate, in case
      // whatever is stuck is also blocking a normal render from reaching
      // the login screen.
      purgeStaleSupabaseKeys()
      window.location.assign('/login')
    }, 5000)

    try {
      await supabase.auth.signOut()
    } finally {
      signedOut = true
      clearTimeout(forceRedirectTimer)
    }

    // Safety net: guarantee no stale Supabase session data can leak into a
    // subsequent login or recovery flow in this browser.
    purgeStaleSupabaseKeys()
  }

  const value = { session, client, fundiFileText, loading, error, signOut }

  return (
    <ClientContext.Provider value={value}>{children}</ClientContext.Provider>
  )
}

export function useClient() {
  const context = useContext(ClientContext)
  if (context === undefined) {
    throw new Error('useClient must be used within a ClientProvider')
  }
  return context
}

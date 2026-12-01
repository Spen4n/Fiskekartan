import { randomBytes } from 'node:crypto'

export const reviewPath = '/__compendium_review/'
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export function directLoopback(req) {
  const { localPort, localAddress, remoteAddress } = req.socket
  const host = req.headers.host
  return loopback.has(localAddress) && loopback.has(remoteAddress) &&
    (host === 'localhost:' + localPort || host === '127.0.0.1:' + localPort) &&
    !Object.keys(req.headers).some(key => key === 'forwarded' || key === 'via' ||
      key === 'x-real-ip' || key.startsWith('x-forwarded-'))
}

export function sameOrigin(req) {
  const expected = 'http://' + req.headers.host
  const site = req.headers['sec-fetch-site']
  return (!req.headers.origin || req.headers.origin === expected) &&
    (!site || site === 'same-origin' || site === 'none')
}

export function privateHeaders(res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
}

// The fragment is visible in the owner's terminal and browser only. Exchange it
// before loading the ordinary app, so Supabase Auth never sees a review fragment.
const opener = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Fiskekartan</title>
<p id="message">Opening Fiskekartan…</p>
<script>
const ticket = location.hash.slice(1)
history.replaceState(null, '', location.pathname)
async function enter() {
  if (ticket) {
    const response = await fetch('./session', {
      method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
      headers: { Authorization: 'Bearer ' + ticket }
    })
    if (response.ok) { location.replace('/'); return }
  }
  document.getElementById('message').textContent = 'Open the local review link printed in your terminal.'
}
enter().catch(() => { document.getElementById('message').textContent = 'Could not open Fiskekartan. Reopen the link printed in your terminal.' })
</script></html>`

export function createLocalAccess() {
  const ticket = randomBytes(32).toString('base64url')
  const session = randomBytes(32).toString('base64url')
  return {
    launchPath: reviewPath + 'open#' + ticket,
    // Return true only when the caller can continue to the private catalogue.
    allow(req, res, path) {
      const cookie = 'fk_review_' + req.socket.localPort + '=' + session
      if (path === reviewPath + 'open' && req.method === 'GET') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(opener)
      } else if (path === reviewPath + 'session' && req.method === 'POST') {
        if (req.headers.authorization !== 'Bearer ' + ticket) res.writeHead(403).end()
        else {
          res.setHeader('Set-Cookie', cookie + '; HttpOnly; SameSite=Strict; Path=' + reviewPath)
          res.writeHead(204).end()
        }
      } else if (req.headers.cookie?.split(/;\s*/).includes(cookie)) return true
      else res.writeHead(401).end()
      return false
    },
  }
}

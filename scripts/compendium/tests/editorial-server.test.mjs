import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { createServer } from 'vite'

test('Vite serves the application and denies direct access to raw editorial resources', async (t) => {
  const server = await createServer({
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, open: false }
  })
  await server.listen()
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  assert.equal((await fetch(base + '/')).status, 200)
  const file = 'compendium/species/gadda.json'
  for (const url of [
    '/' + file,
    '/@fs/' + resolve(file).replaceAll('\\', '/'),
    '/compendium/artwork/TEMPORARY.svg'
  ])
    assert.equal((await fetch(base + url)).status, 403)
})

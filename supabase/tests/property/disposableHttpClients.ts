import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

// Call only after openFl5Lab verified the disposable DB marker. Credentials stay inside this helper.
export function disposableHttpClients(workdir: string) {
  const env = readDisposableEnv(workdir)
  const service = createClient(env.API_URL, env.SERVICE_ROLE_KEY, options)
  const publicClient = () => createClient(env.API_URL, env.ANON_KEY, options)
  async function account() {
    const tag = randomUUID().replaceAll('-', '').slice(0, 12)
    const credentials = { email: 'lab-' + tag + '@example.test', password: randomUUID() }
    const { data, error } = await service.auth.admin.createUser({
      ...credentials, email_confirm: true, user_metadata: { username: 'Lab_' + tag },
    })
    if (error || !data.user) throw new Error('Disposable account creation failed')
    const client = publicClient()
    if ((await client.auth.signInWithPassword(credentials)).error) throw new Error('Disposable sign-in failed')
    return { id: data.user.id, client, credentials }
  }
  return { account, publicClient }
}

// Keys of the disposable stack for tests of the API key model (secret and publishable key,
// legacy service_role JWT). Same guards as above; values are used in memory only.
export function disposableStackKeys(workdir: string) {
  const env = readDisposableEnv(workdir)
  if (!env.SECRET_KEY?.startsWith('sb_secret_') || !env.PUBLISHABLE_KEY?.startsWith('sb_publishable_'))
    throw new Error('The local stack does not provide sb_secret_ / sb_publishable_ keys')
  return {
    apiUrl: env.API_URL, secretKey: env.SECRET_KEY, publishableKey: env.PUBLISHABLE_KEY,
    legacyServiceRoleKey: env.SERVICE_ROLE_KEY, anonKey: env.ANON_KEY, clientOptions: options,
  }
}

function readDisposableEnv(workdir: string) {
  const config = readFileSync(resolve(workdir, 'supabase/config.toml'), 'utf8')
  if (!/^project_id\s*=\s*"fl5-test-[a-z0-9-]+"\s*$/m.test(config)) throw new Error('Unexpected FL5 project ID')
  let output: string
  try {
    output = execFileSync(process.execPath, [resolve('node_modules/supabase/dist/supabase.js'), '--workdir', workdir, 'status', '-o', 'env'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch { throw new Error('Could not read isolated local stack settings') }
  const env = Object.fromEntries(output.split(/\r?\n/).flatMap(line => {
    const match = /^([A-Z_]+)="([^"]*)"$/.exec(line)
    return match ? [[match[1], match[2]]] : []
  }))
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1):55321\/?$/.test(env.API_URL) || !env.ANON_KEY || !env.SERVICE_ROLE_KEY)
    throw new Error('FL5 HTTP tests require local credentials on port 55321')
  return env
}

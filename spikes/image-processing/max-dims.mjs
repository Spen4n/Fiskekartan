// Max-dimension check: 2048 x 2048 inputs, fresh worker per format, 6 runs each.
import { execSync } from 'node:child_process'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
const raw = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const st = JSON.parse(raw.slice(raw.indexOf('{')))
const FN = `${st.API_URL}/functions/v1/e0-image-spike`, K = st.ANON_KEY ?? st.PUBLISHABLE_KEY
const call = (a, body) => fetch(`${FN}?action=${a}`, { method: 'POST', headers: { Authorization: `Bearer ${K}` }, body })
const restart = () => { execSync('docker restart supabase_edge_runtime_Fishingproject', { stdio: 'ignore' }); execSync('powershell -c "Start-Sleep 5"') }
const dir = 'spikes/image-processing/samples/'
const fmt = process.argv[2]
if (fmt === 'webp' && !existsSync(dir + 'max-2048x2048.webp')) {
  const r = await call('process', readFileSync(dir + 'max-2048x2048.jpeg'))
  writeFileSync(dir + 'max-2048x2048.webp', Buffer.from(await r.arrayBuffer()))
}
restart()
const b = readFileSync(dir + `max-2048x2048.${fmt}`)
const runs = []
for (let i = 0; i < 6; i++) {
  const r = await call('process', b)
  if (!r.ok) { runs.push(`ERR${r.status}`); continue }
  const o = Buffer.from(await r.arrayBuffer())
  const m = JSON.parse(r.headers.get('x-e0-metrics'))
  runs.push({ total: m.ms.total, decode: m.ms.decode, encode: m.ms.encode, out: o.length, dims: `${m.outWidth}x${m.outHeight}` })
}
console.log(JSON.stringify({ fmt, inBytes: b.length, runs }))
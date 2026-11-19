import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const raw = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const st = JSON.parse(raw.slice(raw.indexOf('{')))
const FN = `${st.API_URL}/functions/v1/e0-image-spike?action=process`, K = st.ANON_KEY ?? st.PUBLISHABLE_KEY
execSync('docker restart supabase_edge_runtime_Fishingproject', { stdio: 'ignore' }); execSync('powershell -c "Start-Sleep 5"')
const d = 'spikes/image-processing/samples/'
const files = ['max-2048x2048.jpeg', 'max-2048x2048.png', 'max-2048x2048.webp', 'libheif-example.heic', 'synthetic-1536x2048-o8.jpg']
const res = []
for (let i = 0; i < 4; i++) for (const f of files) {
  const r = await fetch(FN, { method: 'POST', headers: { Authorization: `Bearer ${K}` }, body: readFileSync(d + f) })
  await r.arrayBuffer()
  res.push(r.ok ? Math.round(JSON.parse(r.headers.get('x-e0-metrics')).ms.total) : `ERR${r.status}`)
}
console.log(JSON.stringify({ sequence: files, totalMs: res, failures: res.filter((x) => typeof x === 'string').length }))
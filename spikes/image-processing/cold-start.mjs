import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const raw = execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const st = JSON.parse(raw.slice(raw.indexOf('{')))
const FN = `${st.API_URL}/functions/v1/e0-image-spike?action=process`, K = st.ANON_KEY ?? st.PUBLISHABLE_KEY
const out = {}
for (const f of process.argv.slice(2)) {
  const b = readFileSync('spikes/image-processing/samples/' + f)
  const res = []
  for (let i = 0; i < 8; i++) {
    execSync('docker restart supabase_edge_runtime_Fishingproject', { stdio: 'ignore' }); execSync('powershell -c "Start-Sleep 4"')
    const r = await fetch(FN, { method: 'POST', headers: { Authorization: `Bearer ${K}` }, body: b })
    await r.arrayBuffer()
    res.push(r.ok ? Math.round(JSON.parse(r.headers.get('x-e0-metrics')).ms.total) : `ERR${r.status}`)
  }
  out[f] = { coldFirstRequestMs: res, failures: res.filter((x) => typeof x === 'string').length }
}
console.log(JSON.stringify(out))
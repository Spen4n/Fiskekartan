/// <reference types="node" />
// Real Auth sessions and PostgREST on the disposable local stack. Only the fixture
// creator uses the admin key; every map read uses the app's normal backend adapter.
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, expect, it } from 'vitest'
import { createFavouritesBackend } from '../../../src/pins/favourites/favouritesApi.ts'
import { createMapZonesBackend } from '../../../src/pins/zones/mapZonesApi.ts'
import type { MapCell } from '../../../src/pins/zones/mapGrid.ts'
import { sql } from './harness.ts'

const clients = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
const ids: string[] = []
let admin: SupabaseClient
const grid: MapCell[] = Array.from({length:20},(_,i)=>{
  const x=151+i%5, y=-1+Math.floor(i/5)
  return [[x,y],[x+1,y],[x+1,y+1],[x,y+1]]
})

afterAll(async () => {
  try {
    if (ids.length) {
      await sql.begin(async tx => {
        await tx`delete from public.pins where owner_id = any(${ids}::uuid[])`
        await tx`delete from public.pin_registry where owner_id = any(${ids}::uuid[])`
      })
      for (const id of ids) {
        const {error} = await admin.auth.admin.deleteUser(id)
        if (error) throw error
      }
    }
  } finally { await sql.end() }
})

async function actors() {
  const output = execSync('npx supabase status -o env',{stdio:['ignore','pipe','ignore']}).toString()
  const env = Object.fromEntries([...output.matchAll(/^([A-Z0-9_]+)="?([^"\r\n]*)"?$/gm)].map(m=>[m[1],m[2]]))
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(env.API_URL) || !env.ANON_KEY || !env.SERVICE_ROLE_KEY)
    throw new Error('A running local Supabase stack is required')
  admin=createClient(env.API_URL,env.SERVICE_ROLE_KEY,clients)
  const guest=createClient(env.API_URL,env.ANON_KEY,clients)
  async function user() {
    const suffix=randomUUID().slice(0,8), email=`zones-${suffix}@example.test`, password=randomUUID()
    const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:`Zones_${suffix}`}})
    if(error || !data.user) throw error ?? new Error('Missing local fixture user')
    ids.push(data.user.id)
    const client=createClient(env.API_URL,env.ANON_KEY,clients)
    const login=await client.auth.signInWithPassword({email,password})
    if(login.error) throw login.error
    return client
  }
  return { a: await user(), b: await user(), guest }
}

it('serves the authorized viewport and members over HTTP to two users and an anonymous visitor, including after privatization',async()=>{
  const { a, b, guest } = await actors()
  async function pin(visibility:string,name:string) {
    const {data,error}=await a.rpc('create_pin',{p_name:name,p_latitude:-0.5,p_longitude:151.3,p_permit_required:'no',
      p_visibility:visibility,p_note:'Only the test owner can read this'})
    if(error) throw error
    return data as string
  }
  const pub=await pin('public','Shared reef'), priv=await pin('private','Private cove')
  const signal=new AbortController().signal
  for(const viewer of [guest,b,a]) {
    const api=createMapZonesBackend(viewer)
    const zones=await api.list(grid,7,signal)
    expect(zones.find(z=>z.zone===0)?.total).toBe(viewer===a?2:1)
    const detail=await api.detail(grid,7,0,null,signal)
    expect(detail.spots.map(p=>p.id)).toContain(pub)
    expect(detail.spots.some(p=>p.id===priv)).toBe(viewer===a)
    expect(JSON.stringify(detail)).not.toContain('Only the test owner')
    if(viewer!==a) expect(zones[0].spot.isOwn).toBe(false)
  }
  const forbidden=await b.rpc('delete_own_pin',{p_pin_id:pub})
  expect(forbidden.error?.code).toBe('FK002')
  const visibility=await a.rpc('set_pin_visibility',{p_pin_id:pub,p_visibility:'private'})
  expect(visibility.error).toBeNull()
  for(const viewer of [guest,b]) {
    const api=createMapZonesBackend(viewer)
    expect(await api.list(grid,7,signal)).toEqual([])
    const fresh=await api.detail(grid,7,0,null,signal)
    expect(fresh).toMatchObject({leader:null,total:0,spots:[],species:[]})
  }
})


it('serializes concurrent favourite requests and removes only the caller’s copy through PostgREST', async () => {
  const { a, b, guest } = await actors()
  const created = await a.rpc('create_pin', { p_name: 'Tidal inlet', p_description: 'Old account',
    p_latitude: 38.3, p_longitude: -19.1, p_permit_required: 'no', p_visibility: 'public', p_note: 'Owner only' })
  if (created.error) throw created.error
  const original = created.data as string
  const signal = new AbortController().signal
  const api = createFavouritesBackend(b)
  const attempts = await Promise.allSettled([api.saveCopy(original), api.saveCopy(original)])
  expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(attempts.find(result => result.status === 'rejected')).toMatchObject({ reason: { code: '23505' } })
  const copy = await api.savedId(original)
  expect(copy).toEqual(expect.any(String))
  if (!copy) throw new Error('Missing private copy')
  expect((await api.list(null, signal)).spots).toMatchObject([{ id: copy, name: 'Tidal inlet', visibility: 'private' }])
  expect((await createFavouritesBackend(a).list(null, signal)).spots).toEqual([])
  expect((await guest.rpc('list_my_favorites')).error?.code).toBe('42501')
  const count = async () => {
    const { data, error } = await a.rpc('get_pin_owner_info', { p_pin_ids: [original] })
    if (error) throw error
    return data[0]?.favorite_count
  }
  expect(await count()).toBe(1)
  for (const client of [guest, a]) {
    const response = await client.from('pins').select('pin_id').eq('pin_id', copy)
    expect(response.error).toBeNull()
    expect(response.data).toEqual([])
  }
  expect((await a.rpc('set_owned_favorite', { p_pin_id: copy, p_saved: false })).error?.code).toBe('FK002')
  expect((await a.rpc('set_pin_visibility', { p_pin_id: original, p_visibility: 'private' })).error).toBeNull()
  expect((await b.from('pins').select('pin_id').eq('pin_id', original)).data).toEqual([])
  expect(await api.savedId(original)).toBe(copy)
  const snapshot = await b.from('pins').select('name,description').eq('pin_id', copy).single()
  expect(snapshot.error).toBeNull()
  expect(snapshot.data).toEqual({ name: 'Tidal inlet', description: 'Old account' })
  await api.setOwned(copy, false)
  expect(await api.savedId(original)).toBeNull()
  expect((await api.list(null, signal)).spots).toEqual([])
  expect(await count()).toBe(0)
})

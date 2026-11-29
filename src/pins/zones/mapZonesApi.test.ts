import { expect,it,vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { createMapZonesBackend } from './mapZonesApi'

it('sends only geometry and category flags, passes the abort signal, validates designs', async () => {
  const abortSignal=vi.fn(async()=>({data:[{zone:5,total:3000,spot:{id:'winner',design:null,popularity:105}}],error:null}))
  const rpc=vi.fn(()=>({abortSignal}))
  const api=createMapZonesBackend({rpc} as unknown as SupabaseClient)
  const signal=new AbortController().signal
  const [zone]=await api.list([],7,signal)
  expect(rpc).toHaveBeenCalledWith('get_map_zones',{p_cells:[],p_filter:7})
  expect(abortSignal).toHaveBeenCalledWith(signal)
  expect(zone.spot.design).toEqual(FLOTET_V1)
  expect(zone.spot.popularity).toBe(105)
  expect(zone.total).toBe(3000)
})
it('re-reads member pages with the original geometry, category flags and opaque last id', async () => {
  const abortSignal=vi.fn(async()=>({data:{leader:null,spots:[],species:[],total:0,next:null},error:null}))
  const rpc=vi.fn(()=>({abortSignal}))
  const result=await createMapZonesBackend({rpc} as unknown as SupabaseClient).detail([],1,3,'previous',new AbortController().signal)
  expect(rpc).toHaveBeenCalledWith('get_map_zone_detail',{p_cells:[],p_filter:1,p_zone:3,p_after:'previous'})
  expect(result.spots).toEqual([])
})
it('propagates backend failures instead of showing old results', async () => {
  const api=createMapZonesBackend({rpc:()=>({abortSignal:async()=>({data:null,error:{code:'failed'}})})} as unknown as SupabaseClient)
  await expect(api.list([],1,new AbortController().signal)).rejects.toEqual({code:'failed'})
  await expect(api.detail([],1,0,null,new AbortController().signal)).rejects.toEqual({code:'failed'})
})

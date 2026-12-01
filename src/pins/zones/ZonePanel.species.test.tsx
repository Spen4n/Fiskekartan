import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { SpeciesContext } from '../../species/SpeciesContext'
import { fakeSpeciesBackend } from '../../species/testing'
import type { Species } from '../../supabase/backend'
import type { MapSpot } from './mapZonesApi'
import ZonePanel from './ZonePanel'

vi.mock('../popup/PinSlot3D', () => ({default: () => <canvas />}))
const language = document.documentElement.lang
afterEach(() => { document.documentElement.lang = language })
const leader: MapSpot = {id:'spot',name:'Bay',latitude:56,longitude:15,isOwn:false,popularity:1,permitRequired:'no',
  visibility:'public',pinType:'normal',creator:'Creator',design:FLOTET_V1}
const species:Species[] = Array.from({length:32},(_,i)=>({id:i+1,slug:'test-'+i,scientificName:'Test '+i,
  nameEn:'Northern lake species '+String(i).padStart(2,'0'),nameSv:'Nordlig sjöart '+String(i).padStart(2,'0')}))
function mount(fish:Species[],lang='en') {
  document.documentElement.lang=lang
  const detail=vi.fn(async()=>({leader,spots:[leader],species:fish,total:2,next:null}))
  const onOpen=vi.fn()
  const view=render(<SpeciesContext.Provider value={fakeSpeciesBackend({getSpecies:async id=>({species:fish.find(s=>s.id===id)??null,error:null})})}>
    <ZonePanel backend={{list:vi.fn(),detail}} frame={{cells:[],zones:[]}} filter={1} zone={3} onOpen={onOpen} onClose={vi.fn()}/>
  </SpeciesContext.Provider>)
  return {view,detail,onOpen}
}
it('starts closed, deduplicates ids, opens more than 15 cards from a keyboard and keeps spots accessible',async()=>{
  const {detail,onOpen,view}=mount([...species,species[2]])
  const title=await screen.findByRole('button',{name:'Fish in This Area (32 species)'})
  expect(title.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('button',{name:species[0].nameEn})).toBeNull()
  const region=document.getElementById(title.getAttribute('aria-controls')!)!
  expect(region.hidden).toBe(true)
  expect(region.className).toContain('zone-panel__fish-scroll')
  title.focus()
  await userEvent.keyboard('{Enter}')
  expect(title.getAttribute('aria-expanded')).toBe('true')
  expect(within(region).getAllByRole('button')).toHaveLength(32)
  fireEvent.click(within(region).getByRole('button',{name:species[31].nameEn}))
  await screen.findByRole('heading',{name:species[31].nameEn})
  // The compact view, not the full Compendium; no profile is published for this fixture.
  expect(screen.queryByRole('dialog',{name:'Fish Compendium'})).toBeNull()
  expect(await screen.findByText('A full profile has not been published yet.')).toBeTruthy()
  expect(screen.queryByRole('button',{name:'View in Fish Compendium'})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Back to area'}))
  await waitFor(()=>expect(document.activeElement).toBe(screen.getByRole('button',{name:species[31].nameEn})))
  expect(screen.getByRole('button',{name:'Fish in This Area (32 species)'}).getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(screen.getByRole('button',{name:'Fish in This Area (32 species)'}))
  fireEvent.click(screen.getByRole('button',{name:leader.name}))
  expect(onOpen).toHaveBeenCalledWith(leader.id)
  expect(detail).toHaveBeenCalledTimes(1)
  view.unmount()
  mount(species)
  expect((await screen.findByRole('button',{name:'Fish in This Area (32 species)'})).getAttribute('aria-expanded')).toBe('false')
})
it.each([[0,'0 arter'],[1,'1 art'],[32,'32 arter']] as const)('follows Swedish document language with %s species',async(n,label)=>{
  mount(species.slice(0,n),'sv-SE')
  const title=await screen.findByRole('button',{name:'Fiskar i området ('+label+')'})
  fireEvent.click(title)
  if (n) expect(screen.getByRole('button',{name:species[0].nameSv})).toBeTruthy()
  else expect(screen.getByText('Inga fiskarter rapporterade på offentliga platser i området.')).toBeTruthy()
})

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/AuthContext'
import { MapContext } from '../../components/MapContext'
import { FLOTET_V1 } from '../../pin-design/defaults'
import { fakeWebGL, resetFakeWebGL } from '../../test/fakeWebGL'
import { MockMap } from '../../test/maplibreMock'
import type { PinImagesBackend, SpeciesBackend } from '../../supabase/backend'
import { PinImagesContext } from '../gallery/PinImagesContext'
import { SpeciesContext } from '../../species/SpeciesContext'
import { fakeSpeciesBackend } from '../../species/testing'
import MyFishingSpotsPanel from '../MyFishingSpotsPanel'
import OwnPinsProvider from '../OwnPinsProvider'
import { OwnPinsContext } from '../OwnPinsContext'
import { PinPopupContext } from '../popup/PinPopupContext'
import { DOUBLE_TAP_MS } from './useClusterActions'
import { SETTLE_MS } from './useMapZones'
import MapDiscovery from './MapDiscovery'
import type { MapSpot, MapZone, MapZonesBackend, ZonePage } from './mapZonesApi'

vi.mock('three', async original => (await import('../../test/fakeWebGL')).withFakeWebGL(await original<object>()))
const spot: MapSpot = { id:'leader',name:'Outer reef',latitude:0,longitude:0,creator:'Angler_A',
  design:FLOTET_V1,permitRequired:'no',popularity:26,pinType:'normal',visibility:'public',isOwn:false }
const single: MapZone = {zone:0,total:1,spot}
const cluster = {...single,total:1205}
const perch = {id:2,nameEn:'Perch',nameSv:'Abborre',slug:'abborre',scientificName:'Perca fluviatilis'}
const page: ZonePage = {leader:spot,total:1205,next:'cursor',spots:[{id:'rare',name:'Quiet inlet',isOwn:false,visibility:'public'}],
  species:[{...perch,id:9,nameEn:'Trout'},perch]}
const backendFor = (zones: MapZone[]) => ({
  list:vi.fn<MapZonesBackend['list']>(async()=>zones),
  detail:vi.fn<MapZonesBackend['detail']>(async()=>page),
})
function mount(backend: MapZonesBackend, id: string | null = null, zoom=10, listOwnPins = vi.fn(async () => ({ pins: [], error: null })),
  services: { images?: PinImagesBackend; species?: SpeciesBackend } = {}) {
  const map = new MockMap()
  map.zoom = zoom
  map.project.mockImplementation(([x,y])=>({x:400+(x-map.center.lng)*200,y:300-(y-map.center.lat)*200}))
  const openPinPopup=vi.fn()
  const tree=(userId: string | null)=><AuthContext.Provider value={{status:userId?'signed-in':'signed-out',userId,
    configured:true,email:null,username:null,signIn:vi.fn(),signUp:vi.fn(),signOut:vi.fn()}}>
    <MapContext.Provider value={{map:map as unknown as MapLibreMap,mapView:true}}>
      <PinPopupContext.Provider value={{openPinPopup,closePinPopup:vi.fn(),openPinId:null}}>
        <OwnPinsProvider backend={{listOwnPins, createPin:vi.fn(), setPinVisibility:vi.fn()}}>
          <PinImagesContext.Provider value={services.images ?? null}>
            <SpeciesContext.Provider value={services.species ?? null}><MapDiscovery backend={backend} /></SpeciesContext.Provider>
          </PinImagesContext.Provider>
        </OwnPinsProvider>
      </PinPopupContext.Provider>
    </MapContext.Provider>
  </AuthContext.Provider>
  const view=render(tree(id))
  return {map,openPinPopup,view,as:(id:string|null)=>view.rerender(tree(id))}
}
function click(map: MockMap, pointerType: string) {
  fireEvent.pointerDown(document.body,{pointerType})
  act(()=>map.emit('click',{point:{x:400,y:290}}))
}
async function ready(map: MockMap) {
  await waitFor(()=>expect(map.on.mock.calls.some(([t])=>t==='click')).toBe(true))
  await waitFor(()=>expect(fakeWebGL.instances.at(-1)?.render.mock.calls.at(-1)?.[0].children.some(
    (c:{type:string})=>c.type==='Group')).toBe(true))
}
beforeEach(()=>{resetFakeWebGL();vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null)})
afterEach(()=>{vi.restoreAllMocks()})

it('guest requests public zones only and opens the public singleton with the existing desktop and mobile gestures',async()=>{
  const api=backendFor([single]), {map,openPinPopup}=mount(api)
  api.detail.mockResolvedValue({...page,leader:spot,total:1})
  await ready(map)
  expect(api.list.mock.calls[0][0]).toHaveLength(20)
  expect(api.list.mock.calls[0][1]).toBe(1)
  act(()=>map.emit('mousemove',{point:{x:400,y:290}}))
  expect(await screen.findByText('By Angler_A')).toBeTruthy()
  click(map,'mouse')
  expect(openPinPopup).toHaveBeenCalledWith('leader',undefined)
  openPinPopup.mockClear()
  click(map,'touch')
  expect(await screen.findByText('Outer reef')).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Make private'})).toBeNull()
  expect(openPinPopup).not.toHaveBeenCalled()
  click(map,'touch')
  expect(openPinPopup).toHaveBeenCalledWith('leader',undefined)
})
it('opens a counted cluster, sorts its species, pages through collocated spots and opens any permitted member',async()=>{
  const api=backendFor([cluster])
  api.detail.mockImplementation(async(_cells,_filter,_zone,after)=>after ? {...page,next:null,
    spots:[{id:'last',name:'Last overlapping spot',isOwn:false,visibility:'public'}]} : page)
  const {openPinPopup}=mount(api)
  const button=await screen.findByRole('button',{name:/Fishing area, 1205 spots/})
  fireEvent.click(button,{detail:1})
  expect(screen.queryByRole('dialog',{name:'Fishing area'})).toBeNull()
  expect(await screen.findByText('Quiet inlet')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Fish in This Area (2 species)' }))
  expect(screen.getAllByRole('button',{name:/^(Perch|Trout)$/}).map(b=>b.textContent)).toEqual(['Perch','Trout'])
  fireEvent.click(screen.getByText('Next'))
  fireEvent.click(await screen.findByText('Last overlapping spot'))
  expect(openPinPopup).toHaveBeenCalledWith('last')
  expect(api.detail.mock.calls.map(args=>args[3])).toEqual([null,'cursor'])
})
it('double click and two touch clicks zoom exactly once without opening the area; at max zoom the list remains accessible',async()=>{
  const api=backendFor([cluster]), {map}=mount(api)
  const button=await screen.findByRole('button',{name:/Fishing area, 1205/})
  fireEvent.click(button,{detail:1})
  fireEvent.click(button,{detail:2})
  fireEvent.doubleClick(button)
  expect(map.easeTo).toHaveBeenCalledTimes(1)
  expect(map.easeTo).toHaveBeenCalledWith({center:[0,0],zoom:12})
  await act(async()=>{await new Promise(r=>setTimeout(r,DOUBLE_TAP_MS+25))})
  expect(api.detail).not.toHaveBeenCalled()
  map.zoom=18
  fireEvent.pointerDown(button,{pointerType:'touch'});fireEvent.click(button,{detail:1})
  fireEvent.pointerDown(button,{pointerType:'touch'});fireEvent.click(button,{detail:1})
  expect(await screen.findByText('Quiet inlet')).toBeTruthy()
  expect(map.easeTo).toHaveBeenCalledTimes(1)
})
it('sends combined owner filters to the server and admits a zero-score private spot through the private filter',async()=>{
  const api=backendFor([])
  api.list.mockImplementation(async(_c,filter)=>filter===2?[{...single,spot:{...spot,id:'own',name:'My reed bed',
    visibility:'private',popularity:0,isOwn:true}}]:[cluster])
  const {map}=mount(api,'B')
  await screen.findByRole('button',{name:/Fishing area, 1205/})
  fireEvent.click(screen.getByRole('button',{name:'Map spots'}))
  fireEvent.click(screen.getByText('Public spots'))
  fireEvent.click(screen.getByText('My favourites'))
  await waitFor(()=>expect(api.list.mock.calls.at(-1)?.[1]).toBe(2))
  await ready(map)
  click(map,'touch')
  expect(await screen.findByRole('heading',{name:'My reed bed'})).toBeTruthy()
  expect(screen.queryByRole('button',{name:/Fishing area, 1205/})).toBeNull()
})
it('discards a delayed authenticated summary on logout and never renders its private name as a guest',async()=>{
  const api=backendFor([])
  let deliver!: (zones:MapZone[])=>void
  api.list.mockImplementation(async(_cells,filter)=>filter===7?new Promise(resolve=>{deliver=resolve}):[])
  const app=mount(api,'A')
  await waitFor(()=>expect(api.list).toHaveBeenCalledTimes(1))
  const signal=api.list.mock.calls[0][2]
  app.as(null)
  expect(signal.aborted).toBe(true)
  await act(async()=>deliver([{...cluster,spot:{...spot,name:'Private before logout',visibility:'private',isOwn:true}}]))
  expect(screen.queryByLabelText(/Private before logout/)).toBeNull()
  expect(api.list.mock.calls.at(-1)?.[1]).toBe(1)
})
it('never fetches on the globe, coalesces settled movement and rechecks resize; dropping below zoom 7 cancels',async()=>{
  const api=backendFor([cluster]), app=mount(api,null,6)
  expect(api.list).not.toHaveBeenCalled()
  act(()=>app.map.emitZoom(7))
  await screen.findByRole('button',{name:/Fishing area, 1205/})
  const first=api.list.mock.calls[0]
  act(()=>{
    app.map.emit('movestart');app.map.center.lng+=1
    for(let i=0;i<30;i++){app.map.emit('move');app.map.emit('moveend')}
    app.map.emit('zoomend');app.map.emit('resize')
  })
  expect(first[2].aborted).toBe(true)
  expect(api.list).toHaveBeenCalledTimes(1)
  await waitFor(()=>expect(api.list).toHaveBeenCalledTimes(2))
  expect(api.list.mock.calls[1][0]).not.toEqual(first[0])
  Object.defineProperty(app.map.container,'clientWidth',{value:350,configurable:true})
  act(()=>app.map.emit('resize'))
  await waitFor(()=>expect(api.list).toHaveBeenCalledTimes(3))
  act(()=>app.map.emitZoom(6.9))
  expect(api.list.mock.calls[2][2].aborted).toBe(true)
  expect(screen.queryByRole('button',{name:/Fishing area, 1205/})).toBeNull()
  await act(async()=>{await new Promise(r=>setTimeout(r,SETTLE_MS+10))})
  expect(api.list).toHaveBeenCalledTimes(3)
})
it('a fresh empty detail response after privatization exposes no cached leader or member',async()=>{
  const api=backendFor([cluster])
  api.detail.mockResolvedValue({total:0,leader:null,next:null,species:[],spots:[]})
  mount(api)
  fireEvent.click(await screen.findByRole('button',{name:/Fishing area, 1205/}))
  const area=await screen.findByRole('dialog',{name:'Fishing area'})
  await screen.findByText('No fishing spots available in this area.')
  expect(area.textContent).not.toContain(spot.name)
  expect(area.textContent).not.toContain('Quiet inlet')
})
it('clears failed summaries and offers a working retry',async()=>{
  const api=backendFor([cluster])
  api.list.mockRejectedValueOnce(new Error('offline'))
  mount(api)
  fireEvent.click(await screen.findByRole('button',{name:'Retry'}))
  expect(await screen.findByRole('button',{name:/Fishing area, 1205/})).toBeTruthy()
})

it('opens an unranked private pin directly from My Fishing Spots without changing the map', () => {
  const openPinPopup = vi.fn(), onClose = vi.fn(), onSelect = vi.fn()
  render(<OwnPinsContext.Provider value={{backend:null,status:'ready',revision:0,ensureList:vi.fn(),reload:vi.fn(),pins:[{
    ...spot,id:'hidden-by-popularity',name:'My shore',visibility:'private',createdAt:'2026-11-29',
  }]}}>
    <PinPopupContext.Provider value={{openPinPopup,closePinPopup:vi.fn(),openPinId:null}}>
      <MyFishingSpotsPanel onSelect={onSelect} onClose={onClose} />
    </PinPopupContext.Provider>
  </OwnPinsContext.Provider>)
  fireEvent.click(screen.getByRole('button',{name:'Open My shore'}))
  expect(openPinPopup).toHaveBeenCalledWith('hidden-by-popularity')
  expect(onClose).toHaveBeenCalledOnce()
  expect(onSelect).not.toHaveBeenCalled()
})

it('does not show cached foreign preview or photos after its new read loses access', async () => {
  const api = backendFor([single])
  api.detail.mockResolvedValue({ total: 0, leader: null, spots: [], species: [], next: null })
  const { map } = mount(api)
  await ready(map)
  click(map, 'touch')
  await waitFor(() => expect(api.detail).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog', { name: 'Fishing spot' })).toBeNull()
  expect(screen.queryByText('Outer reef')).toBeNull()
})

it('offers each adjacent zone a distinct touch and keyboard target even when its models overlap', async () => {
  const neighbour = {...single,zone:1,spot:{...spot,id:'neighbour',name:'Close neighbour',longitude:0.001}}
  const {openPinPopup}=mount(backendFor([cluster,neighbour]))
  await screen.findByRole('button',{name:/Fishing area, 1205/})
  fireEvent.click(screen.getByRole('button',{name:'Map spots'}))
  fireEvent.click(screen.getByRole('button',{name:'Close neighbour'}))
  expect(openPinPopup).toHaveBeenCalledWith('neighbour',undefined)
})

it('uses the winning creator model and that pin’s flame level for a cluster', async () => {
  const winner = { ...spot, popularity: 5, design: { ...FLOTET_V1, shapes: [FLOTET_V1.shapes[0]] } }
  const { map } = mount(backendFor([{ ...cluster, total: 5000, spot: winner }]))
  await ready(map)
  const scene = fakeWebGL.instances[0].render.mock.calls.at(-1)?.[0]
  const model = scene.children.find((c: { type: string }) => c.type === 'Group')
  expect(model.userData.flameLevel).toBe(1)
  expect(model.children[0].children[0].children[0].children.filter((c: { type: string }) => c.type === 'Mesh')).toHaveLength(1)
})

it('does not load a signed-in user’s worldwide collection to browse, filter or preview another user’s spot', async () => {
  const api = backendFor([single])
  api.detail.mockResolvedValue({ ...page, total: 1, leader: spot })
  const listOwnPins = vi.fn(async () => ({pins: [], error: null}))
  const { map } = mount(api, 'B', 10, listOwnPins)
  await ready(map)
  click(map, 'touch')
  await screen.findByText('By Angler_A')
  fireEvent.click(screen.getByRole('button', {name:'Map spots'}))
  fireEvent.click(screen.getByText('My favourites'))
  await waitFor(() => expect(api.list.mock.calls.at(-1)?.[1]).toBe(3))
  expect(listOwnPins).not.toHaveBeenCalled()
})

function hoverMesh(map: MockMap, x=400, y=290) {
  act(() => map.emit('mousemove',{point:{x,y}}))
}
function hoverImages(): PinImagesBackend {
  return {
    listPinImages:vi.fn(async()=>({slots:[
      {imageId:'pending',sortOrder:0,state:'reserved' as const},
      {imageId:'first',sortOrder:1,state:'active' as const},
      {imageId:'second',sortOrder:2,state:'active' as const},
    ],error:null})),
    getImageUrls:vi.fn(async(ids:string[])=>({urls:Object.fromEntries(ids.map(id=>[id,'/test/'+id])),error:null})),
    requestUpload:vi.fn(), uploadRaw:vi.fn(), processUpload:vi.fn(),
  }
}
const fishList = ['Perch','Pike','Trout','Zander','Bass','Carp'].map((nameEn,i)=>({...perch,nameEn,id:i+1}))

it('shows one authorized image, three species, author, status and the public original’s count in a passive card',async()=>{
  const api=backendFor([single]), images=hoverImages()
  api.detail.mockResolvedValue({...page,leader:spot,total:1,species:fishList})
  const {map}=mount(api,null,10,undefined,{images})
  await ready(map)
  hoverMesh(map)
  const card=await screen.findByRole('tooltip',{name:'Fishing spot preview'})
  const read=within(card)
  expect(read.getByRole('heading',{name:spot.name})).toBeTruthy()
  expect(read.getByText('By Angler_A')).toBeTruthy()
  expect(read.getByText('Public')).toBeTruthy()
  expect(read.getByText(/26 favourites/)).toBeTruthy()
  expect(read.getAllByRole('listitem').map(li=>li.textContent)).toEqual(['Perch','Pike','Trout'])
  expect(read.getByText('+3 more')).toBeTruthy()
  expect(card.querySelector('button, a, [tabindex]')).toBeNull()
  await waitFor(()=>expect(card.querySelector('img')?.getAttribute('src')).toBe('/test/first'))
  expect(images.getImageUrls).toHaveBeenCalledExactlyOnceWith(['first'])
  for (let i=0;i<15;i++) hoverMesh(map)
  expect(api.detail).toHaveBeenCalledTimes(1)
  fireEvent.error(card.querySelector('img')!)
  await waitFor(()=>expect(card.querySelector('img')?.getAttribute('src')).toBe('/test/second'))
  expect(card.querySelectorAll('img')).toHaveLength(1)
  fireEvent.mouseLeave(map.canvas)
  expect(screen.queryByRole('tooltip')).toBeNull()
  vi.mocked(images.listPinImages).mockResolvedValue({slots:[{imageId:'second',sortOrder:0,state:'active'}],error:null})
  hoverMesh(map)
  await waitFor(()=>expect(screen.getByRole('tooltip').querySelector('img')?.getAttribute('src')).toBe('/test/second'))
  expect(images.getImageUrls).toHaveBeenCalledTimes(2)
  expect(images.listPinImages).toHaveBeenCalledTimes(2)
  fireEvent.mouseLeave(map.canvas)
  vi.mocked(images.listPinImages).mockResolvedValue({slots:[],error:null})
  api.detail.mockResolvedValue({...page,leader:spot,total:1,species:[]})
  hoverMesh(map)
  const empty=await screen.findByRole('tooltip')
  expect(empty.querySelector('img, ul')).toBeNull()
  expect(images.getImageUrls).toHaveBeenCalledTimes(2)
})

it('rechecks access on every settled visit and discards a previous audience’s late results',async()=>{
  const api=backendFor([single]),images=hoverImages()
  const {map,as}=mount(api,'A',10,undefined,{images})
  await ready(map)
  api.detail.mockResolvedValueOnce({...page,total:1})
  hoverMesh(map)
  await screen.findByRole('tooltip')
  fireEvent.mouseLeave(map.canvas)
  let release!: (page: ZonePage)=>void
  api.detail.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve}))
  hoverMesh(map)
  await waitFor(()=>expect(api.detail).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('tooltip')).toBeNull()
  const signal=api.detail.mock.calls[1][4]
  as(null)
  expect(signal.aborted).toBe(true)
  await act(async()=>release({...page,total:1,leader:{...spot,name:'Former account’s spot',isOwn:true,visibility:'private'}}))
  expect(screen.queryByText('Former account’s spot')).toBeNull()
  api.detail.mockResolvedValue({total:0,leader:null,next:null,species:[],spots:[]})
  await ready(map)
  hoverMesh(map)
  await waitFor(()=>expect(api.detail).toHaveBeenCalledTimes(3))
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(images.listPinImages).toHaveBeenCalledTimes(1)
})

it('shows authorized private species, and only shows original attribution returned for the saved copy',async()=>{
  const saved={...spot,id:'copy',isOwn:true,pinType:'favorite' as const,visibility:'private' as const,creator:null,popularity:0}
  const api=backendFor([{...single,spot:saved}]), species=fakeSpeciesBackend({
    listPinSpecies:vi.fn(async()=>({species:[perch],error:null})),
  })
  api.detail.mockResolvedValue({...page,total:1,leader:saved,species:[],original:{creator:'Source author',favourites:7}})
  const {map}=mount(api,'B',10,undefined,{species})
  await ready(map)
  hoverMesh(map)
  let card=within(await screen.findByRole('tooltip'))
  expect(await card.findByText('Perch')).toBeTruthy()
  expect(card.getByText('Private favourite copy')).toBeTruthy()
  expect(card.getByText('By Source author')).toBeTruthy()
  expect(card.getByText(/7 favourites/)).toBeTruthy()
  fireEvent.mouseLeave(map.canvas)
  api.detail.mockResolvedValue({...page,total:1,leader:saved,species:[],original:null})
  hoverMesh(map)
  card=within(await screen.findByRole('tooltip'))
  expect(card.queryByText(/Source author|[0-9] favourites/)).toBeNull()
})

it('shows the server-ranked three from a dense area on both badge and mesh, with public area species only',async()=>{
  const api=backendFor([cluster]),species=fakeSpeciesBackend()
  const ranked=[{id:spot.id,name:spot.name},{id:'uuid-B',name:'Winner on page 40'},{id:'uuid-C',name:'Tied third'}]
  api.detail.mockResolvedValue({...page,topSpots:ranked,species:[...fishList,fishList[1]]})
  const {map,openPinPopup}=mount(api,'B',10,undefined,{species})
  await ready(map)
  const badge=screen.getByRole('button',{name:/Fishing area, 1205/})
  fireEvent.pointerEnter(badge,{pointerType:'mouse'})
  const card=within(await screen.findByRole('tooltip',{name:'Fishing area preview'}))
  expect(card.getAllByRole('list')[0].textContent).toBe(ranked.map(p=>p.name).join(''))
  expect(card.queryByText('Quiet inlet')).toBeNull()
  expect(card.getByText('+3 more')).toBeTruthy()
  expect(card.getByText('Bass')).toBeTruthy()
  expect(species.listPinSpecies).not.toHaveBeenCalled()
  fireEvent.pointerEnter(badge,{pointerType:'mouse'})
  hoverMesh(map)
  expect(api.detail).toHaveBeenCalledTimes(1)
  fireEvent.pointerOut(badge,{pointerType:'mouse',relatedTarget:map.canvas,clientX:400,clientY:290})
  hoverMesh(map)
  expect(screen.getByRole('tooltip')).toBeTruthy()
  expect(api.detail).toHaveBeenCalledTimes(1)
  fireEvent.mouseLeave(map.canvas)
  expect(screen.queryByRole('tooltip')).toBeNull()
  hoverMesh(map)
  await screen.findByRole('tooltip',{name:'Fishing area preview'})
  click(map,'mouse')
  expect(screen.queryByRole('tooltip')).toBeNull()
  await screen.findByRole('dialog',{name:'Fishing area'})
  expect(openPinPopup).not.toHaveBeenCalled()
})

it('a quick pass over a badge and touch contact do not load a hover card',async()=>{
  const api=backendFor([cluster])
  mount(api)
  const badge=await screen.findByRole('button',{name:/Fishing area, 1205/})
  fireEvent.pointerEnter(badge,{pointerType:'mouse'})
  fireEvent.pointerLeave(badge,{pointerType:'mouse'})
  fireEvent.pointerEnter(badge,{pointerType:'touch'})
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,280))})
  expect(api.detail).not.toHaveBeenCalled()
  expect(screen.queryByRole('tooltip')).toBeNull()
})

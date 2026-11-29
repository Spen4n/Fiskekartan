import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import MyFishingSpotsPanel from '../MyFishingSpotsPanel'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { beforeEach, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/AuthContext'
import { MapContext } from '../../components/MapContext'
import MainMenuItems from '../../components/MainMenuItems'
import { MapNavigationContext } from '../../map/MapNavigationContext'
import { FLOTET_V1 } from '../../pin-design/defaults'
import type { PinDesign } from '../../pin-design/types'
import type { PinPopupBackend } from '../../supabase/backend'
import { MockMap } from '../../test/maplibreMock'
import { resetFakeWebGL } from '../../test/fakeWebGL'
import OwnPinsProvider from '../OwnPinsProvider'
import { usePinPopup } from '../popup/PinPopupContext'
import PinPopupProvider from '../popup/PinPopupProvider'
import MapDiscovery from '../zones/MapDiscovery'
import type { MapSpot, MapZone } from '../zones/mapZonesApi'
import FavouritesProvider from './FavouritesProvider'
import { useFavourites } from './FavouritesContext'
import FavouritesPanel from './FavouritesPanel'
import type { FavouritePage, FavouritesBackend, SavedSpot } from './favouritesApi'

vi.mock('three', async original => (await import('../../test/fakeWebGL')).withFakeWebGL(await original<object>()))
vi.mock('../popup/PinSlot3D', () => ({default: ({design}: {design:PinDesign}) =>
  <div data-testid="preview-design">{design.shapes[0].color}</div>}))
beforeEach(() => resetFakeWebGL())
const frozen = {...FLOTET_V1, shapes:[{...FLOTET_V1.shapes[0],color:7}]}
const copy: SavedSpot = { id:'my-copy', name:'First bay',type:'favorite',visibility:'private',latitude:56,longitude:15,design:frozen }
const button = (name:string) => screen.getByRole('button',{name})
const click = (name:string) => fireEvent.click(button(name))
function Entries({ showSpots = false }: { showSpots?: boolean }) {
  const [spotsOpen, setSpotsOpen] = useState(showSpots)
  const { openPinPopup } = usePinPopup(), {openList} = useFavourites()
  return <><MainMenuItems onSelect={id => { if(id==='my-favourites') openList() }}/>
    <button onClick={()=>openPinPopup('original')}>Visit spot</button>
    {spotsOpen && <MyFishingSpotsPanel onClose={()=>setSpotsOpen(false)} onSelect={vi.fn()} />}</>
}
function mount(opts: {user?: string | null; saved?: boolean; private?: boolean; own?: boolean; map?: boolean; showSpots?: boolean} = {}) {
  let saved = opts.saved ?? false
  const api = {
    savedId:vi.fn<FavouritesBackend['savedId']>(async()=> saved ? (opts.own?'original':copy.id) : null),
    saveCopy:vi.fn<FavouritesBackend['saveCopy']>(async()=>{saved=true;return copy.id}),
    setOwned:vi.fn<FavouritesBackend['setOwned']>(async(_id,value)=>{saved=value}),
    list:vi.fn<FavouritesBackend['list']>(async()=>({spots:saved?[copy]:[],next:null})),
  }
  const popup: PinPopupBackend = {
    getPinDetails:vi.fn(async(id:string)=>({pin:{id, name:id===copy.id?copy.name:'Public bay',description:'Old description',
      permitRequired:'no' as const,permitInfo:null,visibility:id===copy.id||opts.private?'private' as const:'public' as const,
      pinType:id===copy.id?'favorite' as const:'normal' as const,latitude:56,longitude:15,updatedAt:'2026-11-29T00:00:00Z'},error:null})),
    getPinOwnerInfo:vi.fn(async(id:string)=>({info:{ownerUsername:id===copy.id?null:'Creator',ownerId:id===copy.id||opts.own?'B':'A',
      isOwn:id===copy.id||!!opts.own,design:id===copy.id?frozen:FLOTET_V1,favoriteCount:saved&&!opts.own?5:4},error:null})),
    getPrivateNote:vi.fn(async()=>({note:null,error:null})),deletePin:vi.fn(),savePinEdit:vi.fn(),listEditPhotos:vi.fn(),
  }
  const listOwnPins=vi.fn(async()=>({pins:[],error:null}))
  const ownBackend={listOwnPins,createPin:vi.fn(),setPinVisibility:vi.fn()}
  const fly=vi.fn(), map=new MockMap()
  map.zoom=10
  const spots:MapSpot={id:'original',name:'Public bay',latitude:56,longitude:15,creator:'A',pinType:'normal',visibility:'public',
    permitRequired:'no',isOwn:false,popularity:5,design:frozen}
  const zones={list:vi.fn(async():Promise<MapZone[]>=>[{zone:0,total:2,spot:saved?spots:{...spots,id:'other',name:'Harbour',popularity:4,design:FLOTET_V1}}]),detail:vi.fn()}
  const tree=(userId:string|null)=><AuthContext.Provider value={{userId,status:userId?'signed-in':'signed-out',configured:true,
    username:null,email:null,signIn:vi.fn(),signUp:vi.fn(),signOut:vi.fn()}}>
    <OwnPinsProvider backend={ownBackend}><FavouritesProvider backend={api}>
      <MapNavigationContext.Provider value={{available:true,viewOnMap:fly,register:vi.fn()}}>
        <PinPopupProvider backend={popup}><Entries showSpots={opts.showSpots}/><FavouritesPanel/>
          {opts.map && <MapContext.Provider value={{map:map as unknown as MapLibreMap,mapView:true}}><MapDiscovery backend={zones}/></MapContext.Provider>}
        </PinPopupProvider>
      </MapNavigationContext.Provider>
    </FavouritesProvider></OwnPinsProvider>
  </AuthContext.Provider>
  const rendered=render(tree(opts.user===undefined?'B':opts.user))
  return {api,popup,fly,zones,listOwnPins,as:(id:string|null)=>rendered.rerender(tree(id)), save:(s:boolean)=>{saved=s}}
}

it('saves once, updates the official count and replaces the cluster leader; a confirmed removal reverses both',async()=>{
  const {api,popup,zones,listOwnPins}=mount({map:true})
  await screen.findByRole('button',{name:/Fishing area, 2 spots, Harbour/})
  click('Visit spot')
  const add=await screen.findByRole('button',{name:'Add to favourites'})
  fireEvent.click(add);fireEvent.click(add)
  await screen.findByLabelText('5 favourites')
  await screen.findByRole('button',{name:/Fishing area, 2 spots, Public bay/})
  expect(api.saveCopy).toHaveBeenCalledExactlyOnceWith('original')
  click('Remove from favourites');click('Cancel')
  expect(api.setOwned).not.toHaveBeenCalled()
  click('Remove from favourites');click('Confirm removal')
  await screen.findByLabelText('4 favourites')
  await screen.findByRole('button',{name:/Fishing area, 2 spots, Harbour/})
  expect(api.setOwned).toHaveBeenCalledExactlyOnceWith(copy.id,false)
  expect(popup.deletePin).not.toHaveBeenCalled()
  expect(zones.list).toHaveBeenCalledTimes(3)
  expect(listOwnPins).not.toHaveBeenCalled()
})
it('keeps a confirmed favourite when its subsequent count read fails and clears the obsolete count',async()=>{
  const {popup}=mount()
  click('Visit spot')
  const add=await screen.findByRole('button',{name:'Add to favourites'})
  await screen.findByLabelText('4 favourites')
  vi.mocked(popup.getPinOwnerInfo).mockRejectedValueOnce(new Error('Read interrupted'))
  fireEvent.click(add)
  await screen.findByRole('button',{name:'Remove from favourites'})
  expect(screen.queryByLabelText('4 favourites')).toBeNull()
  expect(screen.queryByLabelText('5 favourites')).toBeNull()
  expect(screen.getByText('Saved to My Favourites.')).toBeTruthy()
})
it('shows the guest how to sign in and makes no personal read or write',async()=>{
  const {api}=mount({user:null})
  click('Visit spot')
  await screen.findByText(/Sign in through My Profile/)
  expect(screen.queryByRole('button',{name:'My Favourites'})).toBeNull()
  expect(screen.queryByRole('button',{name:'Add to favourites'})).toBeNull()
  expect(api.savedId).not.toHaveBeenCalled()
  expect(api.list).not.toHaveBeenCalled()
})
it('does not offer a foreign private pin as a favourite',async()=>{
  const {api}=mount({private:true})
  click('Visit spot')
  await screen.findByRole('heading',{name:'Public bay'})
  expect(screen.queryByRole('button',{name:/to favourites/})).toBeNull()
  expect(api.savedId).not.toHaveBeenCalled()
})
it('saves and unmarks an owned spot without creating a copy or deleting the pin',async()=>{
  const {api,popup}=mount({own:true,private:true})
  click('Visit spot')
  fireEvent.click(await screen.findByRole('button',{name:'Add to favourites'}))
  fireEvent.click(await screen.findByRole('button',{name:'Remove from favourites'}))
  await screen.findByText('Remove the favourite mark from your fishing spot?')
  click('Confirm removal')
  await screen.findByRole('button',{name:'Add to favourites'})
  expect(api.setOwned.mock.calls).toEqual([['original',true],['original',false]])
  expect(api.saveCopy).not.toHaveBeenCalled()
  expect(popup.deletePin).not.toHaveBeenCalled()
})
it.each(['duplicate','lost response'])('reconciles a %s without writing twice',async(kind)=>{
  const {api,save}=mount()
  api.saveCopy.mockImplementationOnce(async()=>{save(true);throw kind==='duplicate'?{code:'23505'}:new Error('offline')})
  click('Visit spot')
  fireEvent.click(await screen.findByRole('button',{name:'Add to favourites'}))
  await screen.findByRole('button',{name:'Remove from favourites'})
  expect(api.savedId).toHaveBeenCalledTimes(2)
  expect(api.saveCopy).toHaveBeenCalledTimes(1)
})
it('offers a status check after an ambiguous write and confirms recovery without replaying it',async()=>{
  const {api,save}=mount()
  api.savedId.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
  api.saveCopy.mockImplementationOnce(async()=>{save(true);throw new Error('lost response')})
  click('Visit spot')
  fireEvent.click(await screen.findByRole('button',{name:'Add to favourites'}))
  fireEvent.click(await screen.findByRole('button',{name:'Check favourite status'}))
  await screen.findByRole('button',{name:'Remove from favourites'})
  expect(api.saveCopy).toHaveBeenCalledTimes(1)
})
it('keeps the copy and reports a failed removal; a retry must be confirmed again',async()=>{
  const {api}=mount({saved:true})
  api.setOwned.mockRejectedValueOnce(new Error('offline'))
  click('My Favourites')
  fireEvent.click(await screen.findByRole('button',{name:'Remove from favourites'}))
  click('Confirm removal')
  await screen.findByRole('alert')
  expect(screen.getByRole('button',{name:'First bay'})).toBeTruthy()
  click('Remove from favourites');click('Confirm removal')
  await screen.findByText('You haven’t saved any favourites yet.')
  expect(api.setOwned).toHaveBeenCalledTimes(2)
})
it('opens the saved copy with its snapshot, flies to its coordinates and removes it without reading the original',async()=>{
  const {api,popup,fly}=mount({saved:true})
  click('My Favourites')
  await screen.findByRole('button',{name:copy.name})
  expect(screen.getByTestId('preview-design').textContent).toBe('7')
  click('View on map')
  expect(fly).toHaveBeenCalledExactlyOnceWith({pinId:copy.id,latitude:56,longitude:15})
  click('My Favourites');fireEvent.click(await screen.findByRole('button',{name:'Open fishing spot'}))
  const dialog=await screen.findByRole('dialog',{name:copy.name})
  expect(within(dialog).getByTestId('preview-design').textContent).toBe('7')
  fireEvent.click(within(dialog).getByRole('button',{name:'Remove from favourites'}))
  click('Confirm removal')
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.setOwned).toHaveBeenCalledExactlyOnceWith(copy.id,false)
  expect(popup.getPinDetails).toHaveBeenCalledExactlyOnceWith(copy.id)
})
it('loads only when opened, retries failed pages, renders a new selection and pages in both directions',async()=>{
  const {api}=mount({saved:true})
  api.list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({spots:[copy,{...copy,id:'other',name:'Second bay',design:FLOTET_V1}],next:'other'})
    .mockResolvedValueOnce({spots:[{...copy,id:'third',name:'Third bay'}],next:null})
  expect(api.list).not.toHaveBeenCalled()
  click('My Favourites');fireEvent.click(await screen.findByRole('button',{name:'Try again'}))
  fireEvent.click(await screen.findByRole('button',{name:'Second bay'}))
  expect(screen.getByTestId('preview-design').textContent).toBe('0')
  click('Next');await screen.findByRole('button',{name:'Third bay'})
  click('Previous');await screen.findByRole('button',{name:copy.name})
  expect(api.list.mock.calls.map(args=>args[0])).toEqual([null,null,'other',null])
})
it('aborts a previous account’s list and suppresses its delayed private response',async()=>{
  const {api,as}=mount({saved:true})
  let deliver!: (page:FavouritePage)=>void
  api.list.mockImplementationOnce(()=>new Promise(resolve=>{deliver=resolve}))
  click('My Favourites')
  const signal=api.list.mock.calls[0][1]
  as(null)
  expect(signal.aborted).toBe(true)
  await act(async()=>deliver({spots:[copy],next:null}))
  as('C')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText(copy.name)).toBeNull()
})

it.each(['keyboard','touch'])('opens the existing favourites list with the heading heart via %s', async input => {
  const user=userEvent.setup()
  const {api}=mount({saved:true,showSpots:true})
  const panel=await screen.findByRole('dialog',{name:'My Fishing Spots'})
  const heart=within(panel).getByRole('button',{name:'My Favourites'})
  expect(heart.title).toBe('My Favourites')
  expect(heart.parentElement?.querySelector('h2')?.textContent).toBe('My Fishing Spots')
  if (input==='keyboard') {
    await user.tab()
    expect(document.activeElement).toBe(heart)
    await user.keyboard('{Enter}')
  } else {
    await user.pointer([{keys:'[TouchA>]',target:heart},{keys:'[/TouchA]'}])
  }
  expect(screen.queryByRole('dialog',{name:'My Fishing Spots'})).toBeNull()
  const list=await screen.findByRole('dialog',{name:'My Favourites'})
  expect(await within(list).findByRole('button',{name:copy.name})).toBeTruthy()
  expect(api.list).toHaveBeenCalledOnce()
})

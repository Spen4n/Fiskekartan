// Open map-preview.html through the project's Vite server. All data is synthetic.
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { Map as MapLibreMap } from 'maplibre-gl'
import MapHoverPreview from '../../src/pins/layer/MapHoverPreview'
import MyFishingSpotsPanel from '../../src/pins/MyFishingSpotsPanel'
import { PinImagesContext } from '../../src/pins/gallery/PinImagesContext'
import { OwnPinsContext } from '../../src/pins/OwnPinsContext'
import { FLOTET_V1 } from '../../src/pin-design/defaults'
import type { PinImagesBackend } from '../../src/supabase/backend'
import type { MapSpot, MapZonesBackend, ZonePage } from '../../src/pins/zones/mapZonesApi'
import theme from '../../src/styles/theme.css?inline'
import pins from '../../src/pins/pins.css?inline'
import preview from '../../src/pins/layer/mapHover.css?inline'

const spot: MapSpot = { id:'a', name:'A long fishing spot name along the north shore of the lake',
  latitude:0, longitude:0, creator:'Angler_with_a_long_name', pinType:'normal', visibility:'public',
  isOwn:false, permitRequired:'no', design:FLOTET_V1, popularity:28 }
const species = ['Perch', 'Atlantic bluefin tuna', 'Longspeciesnamewithoutspaces', 'Trout', 'Pike'].map((nameEn,id) =>
  ({id,nameEn,nameSv:nameEn,slug:'sp'+id,scientificName:'Test'}))
const ranked = [spot.name,'The eastern islands and their sheltered fishing waters','Unbrokenlongfishingplacenameofthelake']
  .map((name,i)=>({id:String(i),name}))
const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const images: PinImagesBackend = {
  listPinImages:async()=>({slots:[{imageId:'photo',sortOrder:0,state:'active'}],error:null}),
  getImageUrls:async()=>({urls:{photo:image},error:null}),
  requestUpload:unexpected, uploadRaw:unexpected, processUpload:unexpected,
}
function unexpected(): never { throw new Error('Unexpected write in a read-only preview') }
const pause = () => new Promise<void>(resolve=>setTimeout(resolve,12))
function check(ok: boolean, message: string) { if (!ok) throw new Error(message) }

async function run() {
  const surface=document.querySelector<HTMLElement>('#surface')!
  let cases=0
  for (const [w,h,font] of [[320,568,16],[390,844,16],[568,320,16],[844,390,16],[1280,800,16],[1280,800,32]]) {
    const iframe=document.createElement('iframe')
    iframe.width=String(w); iframe.height=String(h); surface.append(iframe)
    const doc=iframe.contentDocument!, win=iframe.contentWindow!
    const style=doc.createElement('style')
    style.textContent=theme+pins+preview+' html,body{margin:0;height:100%}'
    doc.head.append(style); doc.documentElement.style.fontSize=font+'px'
    const mapEl=doc.createElement('div')
    Object.assign(mapEl.style,{position:'relative',height:'100%',width:'100%'})
    doc.body.append(mapEl)
    const map={getContainer:()=>mapEl,on:()=>{},off:()=>{}} as unknown as MapLibreMap
    const root=createRoot(mapEl)
    try {
      for (const total of [1,1205]) {
        const frame={cells:[],zones:[{zone:0,total,spot}]}
        const page: ZonePage={leader:spot,total,topSpots:ranked,species,next:null,spots:[]}
        const backend: MapZonesBackend={list:async()=>frame.zones,detail:async()=>page}
        for (const [x,y] of [[10,10],[w-10,10],[10,h-10],[w-10,h-10],[w/2,h/2]]) {
          const hit={id:spot.id,x,y,height:55,halfWidth:20,below:3}
          flushSync(()=>root.render(<PinImagesContext.Provider value={images}>
            <MapHoverPreview key={total} map={map} hit={hit} zone={frame.zones[0]} frame={frame} backend={backend} filter={1}/>
          </PinImagesContext.Provider>))
          for (let i=0;i<120 && !mapEl.querySelector(total===1?'.map-preview img':'.map-preview ol');i++) await pause()
          await pause()
          const card=mapEl.querySelector<HTMLElement>('[role="tooltip"]')!
          const r=card.getBoundingClientRect(), b=mapEl.getBoundingClientRect()
          const label=w+'×'+h+' @'+font+'px, '+total+' spots, '+x+','+y
          check(win.getComputedStyle(card).visibility==='visible',label+' hidden')
          check(win.getComputedStyle(card).pointerEvents==='none',label+' blocks the map')
          check(r.left>=b.left && r.right<=b.right+1 && r.top>=b.top && r.bottom<=b.bottom+1,label+' outside map')
          check(r.bottom<b.top+y-55 || r.top>b.top+y+3 || r.right<b.left+x-20 ||
            r.left>b.left+x+(total>1?60:20),label+' overlaps marker')
          check(card.scrollHeight<=card.clientHeight+1 && card.scrollWidth<=card.clientWidth+1,label+' overflows')
          for (const el of [card,...card.querySelectorAll('*')]) {
            const css=win.getComputedStyle(el)
            check(![css.overflowX,css.overflowY].some(v=>v==='auto'||v==='scroll'),label+' nested scroller')
          }
          cases++
        }
      }
      const many=Array.from({length:40},(_,id)=>({...spot,id:String(id),createdAt:'2026-01-01'}))
      flushSync(()=>root.render(<OwnPinsContext.Provider value={{pins:many,backend:null,status:'ready',
        revision:0,ensureList:()=>{},reload:()=>{}}}><MyFishingSpotsPanel onClose={()=>{}} onSelect={()=>{}}/></OwnPinsContext.Provider>))
      const heart=mapEl.querySelector<HTMLElement>('[aria-label="My Favourites"]')!
      const panel=mapEl.querySelector<HTMLElement>('[role="dialog"]')!
      check(heart.offsetWidth>=44 && heart.offsetHeight>=44,'Heart touch target at '+w)
      panel.scrollTop=80
      check(panel.scrollTop>0 && panel.scrollWidth<=panel.clientWidth+1,'Panel scrolling at '+w)
      cases++
    } finally { root.unmount(); iframe.remove() }
  }
  return cases
}

void run().then(cases=>{
  document.querySelector('#result')!.textContent=cases+' layout checks passed'
  document.documentElement.dataset.result='passed'
},error=>{
  document.querySelector('#result')!.textContent=String(error)
  document.documentElement.dataset.result='failed'
})

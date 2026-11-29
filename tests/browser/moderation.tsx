// Standalone repeatable browser check using the actual dialogs and synthetic case data.
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import Administration from '../../src/moderation/Administration'
import ReportDialog from '../../src/moderation/ReportDialog'
import { ModerationContext } from '../../src/moderation/ModerationContext'
import type { CaseDetail, ModerationApi } from '../../src/moderation/moderationApi'
import theme from '../../src/styles/theme.css?inline'
import css from '../../src/moderation/moderation.css?inline'

const name = 'Lake with a long name near a public fishing spot and a sheltered bank'
const row = { id: 5, pin_id: '00000000-0000-4000-8000-000000000005', image_id: null, status: 'new' as const,
  opened_at: '2026-01-01', escalated: false, name, reports: 2 }
const detail:CaseDetail = { ...row, target_stamp:"reviewed", allowed_actions:["delete_pin","delete_copies"], version: 2, reports:[], history:[], audit:[],
  content: { name, creator:'Angler', latitude:15, longitude:8, description:'An accessible fishing spot.', images:[] } }
const api = { list:async()=>[row], detail:async()=>detail,
  prepare:async()=>({state:'public',action:'delete_copies', pin:row.pin_id, name, copies:3, references:0, phrase:'DELETE 5', token:'fixture', image:null}) } as unknown as ModerationApi
const delay = (ms:number)=>new Promise<void>(r=>setTimeout(r,ms))
function check(pass:unknown, message:string){ if(!pass) throw new Error(message) }
async function button(name:string) {
  for(let tries=0;tries<40;tries++){
    const found=[...document.querySelectorAll('button')].find(b=>b.textContent?.includes(name))
    if(found) return found
    await delay(10)
  }
  throw new Error('Missing button '+name)
}
async function frame(view:string) {
  const style=document.createElement('style')
  style.textContent=theme+'\n'+css
  document.head.appendChild(style)
  const host=document.createElement('div');document.body.appendChild(host)
  const root=createRoot(host)
  flushSync(()=>root.render(<ModerationContext.Provider value={{api,access:{role:'admin',verified:true,counts:{new:{cases:1,reports:2}}},refresh:()=>{}}}>
    {view==='report' ? <ReportDialog pin={row.pin_id} image={row.pin_id} name={name} close={()=>{}}/> : <Administration close={()=>{}}/>}
  </ModerationContext.Provider>))
  if(view==='case'){
    ;(await button('#5')).click()
    ;(await button('Delete Pin & All Copies')).click()
    check((await button('Confirm permanent action')).disabled,'unconfirmed cascade enabled')
  }else{
    check(document.querySelectorAll('option').length===2,'guest reasons')
    await button('Send report')
  }
  const panel=document.querySelector<HTMLElement>('.mod-panel')!
  const box=panel.getBoundingClientRect()
  check(box.left>=0 && box.right<=innerWidth+1 && box.top>=0 && box.bottom<=innerHeight+1,'panel outside viewport')
  check(panel.clientWidth+1>=panel.scrollWidth,'horizontal panel overflow')
  if(panel.scrollHeight>panel.clientHeight){panel.scrollTop=panel.scrollHeight;check(panel.scrollTop>0,'unreachable content')}
  check(document.activeElement===panel,'lost dialog keyboard focus')
  root.unmount()
}
async function run(){
  const view=new URL(location.href).searchParams.get('frame')
  if(view){await frame(view);return 'Frame passed'}
  let n=0
  for(const [w,h] of [[320,568],[760,360],[1280,800]])for(const kind of ['report','case']){
    const f=document.createElement('iframe')
    f.style.cssText='width:'+w+'px;height:'+h+'px;border:0'
    const u=new URL(location.href);u.searchParams.set('frame',kind)
    f.src=u.href;document.body.appendChild(f)
    try {
      let status=''
      for(let i=0;i<150;i++){
        await delay(20)
        status=f.contentDocument?.documentElement?.dataset.result??''
        if(status)break
      }
      check(status==='passed',kind+' at '+w+'x'+h+': '+f.contentDocument?.querySelector('#result')?.textContent)
      n++
    }finally{f.remove()}
  }
  return n+' moderation layouts passed'
}
void run().then(s=>{document.querySelector('#result')!.textContent=s;document.documentElement.dataset.result='passed'},
  e=>{document.querySelector('#result')!.textContent=String(e);document.documentElement.dataset.result='failed'})

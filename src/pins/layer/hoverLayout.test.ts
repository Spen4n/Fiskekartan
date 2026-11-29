import { expect, it } from 'vitest'
import { positionHoverCard } from './hoverLayout'

it.each([[320,568], [390,844], [568,320], [844,390], [1280,800]])(
  'fits a measured card within a %d × %d map and clears the pin and count badge', (w,h) => {
    const card = document.createElement('aside')
    const map = document.createElement('div')
    Object.defineProperties(map, { clientWidth: {value:w}, clientHeight: {value:h} })
    Object.defineProperty(card, 'offsetHeight', {get: () => parseFloat(card.style.width) < 240 ? 194 : 158})
    for (const x of [9, w/2, w-9]) for (const y of [12, h/2, h-4]) {
      positionHoverCard(card, map, {id:'a',x,y,height:56,halfWidth:25,below:2}, true)
      expect(card.style.visibility).toBe('visible')
      const left=parseFloat(card.style.left), top=parseFloat(card.style.top)
      const right=left+parseFloat(card.style.width), bottom=top+card.offsetHeight
      expect(left).toBeGreaterThanOrEqual(8)
      expect(top).toBeGreaterThanOrEqual(8)
      expect(right).toBeLessThanOrEqual(w-8)
      expect(bottom).toBeLessThanOrEqual(h-8)
      expect(bottom < y-56 || top > y+2 || right < x-25 || left > x+60).toBe(true)
    }
  })

it('does not display a card when a hidden map has no usable viewport', () => {
  const card=document.createElement('aside')
  positionHoverCard(card,document.createElement('div'),{id:'a',x:5,y:5,height:45},false)
  expect(card.style.visibility).toBe('hidden')
})

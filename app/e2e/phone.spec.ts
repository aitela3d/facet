import type { Page } from '@playwright/test'
import { digits, expect, openTimer, prefs, rows, test } from './helpers'

/** A finger as WebKit reports it: pointer events of type touch. */
const finger = (page: Page, type: 'pointerdown' | 'pointerup', selector = '.timer-mid') => page.evaluate(([type, sel]) => {
  const el = document.querySelector(sel!)!
  el.dispatchEvent(new PointerEvent(type!, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 195, clientY: 420 }))
}, [type, selector])
const press = async (page: Page, ms: number) => { await finger(page, 'pointerdown'); await page.waitForTimeout(ms); await finger(page, 'pointerup') }

test('finger: inspection, hold, solve, stop anywhere', async ({ page }) => {
  await openTimer(page)
  await press(page, 60)
  await expect(page.locator('.face.inspecting')).toBeVisible()
  await press(page, 450)
  await expect(page.locator('.face.running')).toBeVisible()
  await expect(page.locator('nav.tabs')).toBeHidden()
  await page.waitForTimeout(700)
  await finger(page, 'pointerdown', '.main')
  await expect(digits(page)).toHaveText(/^0\.\d\d$/)
  await finger(page, 'pointerup', '.main')
  await expect.poll(async () => (await rows(page)).length).toBe(1)
})

test('a real tap starts the inspection, buttons do not', async ({ page }) => {
  await openTimer(page)
  await page.getByRole('button', { name: 'Новый' }).tap()
  await expect(page.locator('.face.idle')).toBeVisible()
  await digits(page).tap()
  await expect(page.locator('.face.inspecting')).toBeVisible()
})

test('nothing to scroll, select or zoom on the timer; tab bar is free', async ({ page }) => {
  await prefs(page, { stages: true })
  await openTimer(page)
  const m = await page.evaluate(() => {
    const main = document.querySelector('.main')!
    const tabs = document.querySelector('nav.tabs')!.getBoundingClientRect()
    const stats = document.querySelector('.timer-stats')!.getBoundingClientRect()
    const cs = getComputedStyle(document.querySelector('.timer-screen')!)
    return {
      over: main.scrollHeight - main.clientHeight, body: document.documentElement.scrollHeight - innerHeight,
      select: cs.webkitUserSelect || cs.userSelect, touch: cs.touchAction, tabsBottom: tabs.bottom, statsBottom: stats.bottom, tabsTop: tabs.top,
      covered: [...document.querySelectorAll('nav.tabs a')].every((a) => { const r = a.getBoundingClientRect(); return a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) && r.height >= 44 }),
      inputs: [...document.querySelectorAll('input')].every((i) => parseFloat(getComputedStyle(i).fontSize) >= 16),
    }
  })
  expect(m).toMatchObject({ over: 0, body: 0, select: 'none', touch: 'none', covered: true })
  expect(m.tabsBottom).toBeLessThanOrEqual(844)
  expect(m.statsBottom).toBeLessThanOrEqual(m.tabsTop)
})

test('a swipe over the timer does not start the inspection', async ({ page }) => {
  await openTimer(page)
  await page.evaluate(() => {
    const el = document.querySelector('.timer-mid')!
    const at = (type: string, y: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 3, pointerType: 'touch', isPrimary: true, clientX: 195, clientY: y }))
    at('pointerdown', 520)
    at('pointerup', 400)
  })
  await expect(page.locator('.face.idle')).toBeVisible()
})

test('after a solve with stages everything still fits, and the hints come back while holding', async ({ page }) => {
  await prefs(page, { stages: true, inspection: false })
  await openTimer(page)
  await press(page, 420)
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(450); await press(page, 30) }
  await expect(page.locator('.stages')).toBeVisible()
  await expect(page.locator('.scramble-net svg')).toBeVisible()
  // The real iPhone has 81 points less: the notch and the bottom strip.
  await page.setViewportSize({ width: 390, height: 763 })
  const free = await page.evaluate(() => {
    const y = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    return { top: y('.digits').top - y('.scramble-tools').bottom, bottom: y('.timer-stats').top - y('.stages').bottom }
  })
  expect(free.top).toBeGreaterThanOrEqual(0)
  expect(free.bottom).toBeGreaterThanOrEqual(0)
  await page.waitForTimeout(500)
  await finger(page, 'pointerdown')
  await expect(page.locator('.face.ready .face-label')).toBeVisible()
  await finger(page, 'pointerup')
})

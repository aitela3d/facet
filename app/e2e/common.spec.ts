import { expect, openTimer, prefs, test } from './helpers'

const PAGES = ['timer', 'train', 'algs', 'algs/oll-26', 'algs/f2l-5', 'algs/pll-gc', 'stats', 'stats/algs', 'stats/history', 'learn', 'learn/1', 'learn/3', 'learn/exam/moves-all', 'learn/exam/algs-OLL', 'settings', 'other', 'other/4x4', 'more']

test('works without the internet after the first visit', async ({ page, context }) => {
  await openTimer(page)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await openTimer(page)
  await page.goto('#/learn/1')
  await expect(page.locator('h1')).toBeVisible()
})

for (const lang of ['ru', 'en']) test(`every page opens and nothing is cut (${lang})`, async ({ page }) => {
  await prefs(page, { lang })
  for (const p of PAGES) {
    if (p !== 'timer') await page.goto(`#/${p}`)
    else await openTimer(page)
    await expect(page.locator('h1').first()).toBeVisible()
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.main')!
      const out: string[] = main.scrollWidth > main.clientWidth ? ['page is wider than the screen'] : []
      for (const el of document.querySelectorAll<HTMLElement>('.app *')) {
        const r = el.getBoundingClientRect()
        if (!r.width || el.closest('.vh, svg')) continue
        const s = getComputedStyle(el)
        if (el.scrollWidth > el.clientWidth + 1 && s.overflowX !== 'visible' && s.overflowX !== 'auto' && s.overflowX !== 'scroll' && s.display !== 'inline') out.push(`cut: ${el.className} "${el.innerText?.slice(0, 40)}"`)
        if (r.right > innerWidth + 1 && !el.closest('[data-scroll-x], .filters')) out.push(`outside: ${el.className} "${el.innerText?.slice(0, 40)}"`)
      }
      return out
    })
    expect(bad, p).toEqual([])
  }
})

test('sound effects: play when on, complete silence when off', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __n: number; __cut: number }
    w.__n = 0; w.__cut = 0
    const { start, stop } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (...a: []) { w.__n++; return start.apply(this, a) }
    AudioBufferSourceNode.prototype.stop = function (...a: []) { w.__cut++; return stop.apply(this, a) }
  })
  const count = () => page.evaluate(() => (window as unknown as { __n: number }).__n)
  await page.goto('#/settings')
  const names = page.locator('.li.sound [role=radio]')
  await expect(names).toHaveText([/^Дерево/, /^Клавиша/, /^Фетр/])
  await expect(names.first()).toHaveAttribute('aria-checked', 'true')
  await names.nth(2).click()
  await expect.poll(count).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Послушать: Клавиша' }).click()
  await page.waitForTimeout(300)
  const sw = page.getByRole('switch', { name: 'Звуковые эффекты' })
  await sw.click()
  const n = await count()
  await page.waitForTimeout(1900) // the rest of the demo must not sound either
  await page.getByRole('switch', { name: 'Инспекция' }).click()
  expect(await count()).toBe(n)
  await expect(names).toHaveCount(0)
  await page.reload()
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  await sw.click()
  await expect.poll(count).toBeGreaterThan(0)
  await expect(names.nth(2)).toHaveAttribute('aria-checked', 'true')
})

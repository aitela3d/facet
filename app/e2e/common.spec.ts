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

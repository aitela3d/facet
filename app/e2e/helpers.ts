import { expect, test as base, type Page } from '@playwright/test'

/** Every test fails if the page reported an error. */
export const test = base.extend<{ errors: string[] }>({
  errors: [async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await use(errors)
    expect(errors).toEqual([])
  }, { auto: true }],
})
export { expect }

export const prefs = (page: Page, p: object) => page.addInitScript((x) => { if (!localStorage.getItem('facet.prefs')) localStorage.setItem('facet.prefs', x) }, JSON.stringify(p))
export const digits = (page: Page) => page.locator('.digits')
export async function openTimer(page: Page) {
  // The same address again would be a reload in the middle of loading.
  if (!page.url().endsWith('#/timer')) await page.goto('#/timer')
  await expect(page.locator('.scramble')).toHaveText(/^([UDLRFB][2']? ?){15,}$/, { timeout: 15_000 })
}
export interface Row { id: string; type: string; deleted: boolean; payload: Record<string, unknown> }
export const rows = (page: Page, type = 'solve') => page.evaluate(async (type) => {
  const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open('facet'); q.onsuccess = () => r(q.result) })
  const all = await new Promise<Row[]>((r) => { const q = db.transaction('records').objectStore('records').getAll(); q.onsuccess = () => r(q.result as Row[]) })
  db.close()
  return all.filter((x) => x.type === type)
}, type) as Promise<Row[]>
/** Records straight into the browser storage, then a reload. */
export async function seed(page: Page, recs: object[]) {
  await page.goto('#/settings')
  await page.waitForSelector('h1')
  await page.evaluate(async (recs) => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open('facet'); q.onsuccess = () => r(q.result) })
    const tx = db.transaction('records', 'readwrite')
    for (const r of recs) tx.objectStore('records').put(r)
    await new Promise((r) => { tx.oncomplete = r })
    db.close()
  }, recs)
  await page.reload()
  await page.waitForSelector('h1')
}
export const solveRecs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, type: 'solve', updatedAt: 1.7e12 + i, deleted: false, dev: 'test', payload: { at: Date.now() - (n - i) * 60_000, ms: 25_000 + ((i * 7919) % 15_000), penalty: i % 40 === 0 ? 'DNF' : 0, scramble: "R U R' U'" } }))

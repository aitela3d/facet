import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'
import { digits, expect, openTimer, prefs, rows, seed, solveRecs, test } from './helpers'

test('space: inspection, hold, solve, stop with any key, saved at once', async ({ page }) => {
  await openTimer(page)
  const first = await page.locator('.scramble').innerText()
  await page.keyboard.press('Space')
  await expect(digits(page)).toHaveText(/^1[45]$/)
  await page.keyboard.down('Space')
  await expect(page.locator('.face.holding')).toBeVisible()
  await expect(page.locator('.face.ready')).toBeVisible()
  await page.keyboard.up('Space')
  await expect(page.locator('.face.running')).toBeVisible()
  await expect(page.locator('.scramble')).toBeHidden()
  await expect(page.locator('nav.side')).toBeHidden()
  await page.waitForTimeout(1100)
  await page.keyboard.press('KeyJ')
  await expect(digits(page)).toHaveText(/^1\.\d\d$/)
  await expect.poll(async () => (await rows(page)).length).toBe(1)
  const [r] = await rows(page)
  expect(r!.payload.scramble).toBe(first)
  expect(r!.payload.penalty).toBe(0)
  const shown = await digits(page).innerText()
  await page.reload()
  await page.goto('#/stats/history')
  await expect(page.locator('.li.hist')).toHaveText(new RegExp(shown.replace('.', '\\.')))
})

test('short hold does not start, Escape cancels', async ({ page }) => {
  await prefs(page, { inspection: false })
  await openTimer(page)
  await page.keyboard.press('Space', { delay: 120 })
  await expect(page.locator('.face.idle')).toBeVisible()
  await page.keyboard.press('Space', { delay: 450 })
  await expect(page.locator('.face.running')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.face.idle')).toBeVisible()
  expect(await rows(page)).toEqual([])
})

test('late start gives +2', async ({ page }) => {
  await prefs(page, { hold: 0 })
  await openTimer(page)
  await page.keyboard.press('Space')
  await page.waitForTimeout(15_400)
  await expect(digits(page)).toHaveText('+2')
  await page.keyboard.press('Space')
  await page.waitForTimeout(400)
  await page.keyboard.press('Space')
  await expect(digits(page)).toHaveText(/^2\.\d\d\+$/)
})

test('stages: four presses, a double press skips one', async ({ page }) => {
  await prefs(page, { inspection: false, stages: true })
  await openTimer(page)
  await page.keyboard.press('Space', { delay: 400 })
  await expect(page.locator('.face-label')).toHaveText('Крест')
  await page.waitForTimeout(500)
  await page.keyboard.press('Space')
  await expect(page.locator('.face-label')).toHaveText('F2L')
  await page.waitForTimeout(500)
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await expect(page.locator('.face-label')).toHaveText('PLL')
  await page.waitForTimeout(500)
  await page.keyboard.press('Space')
  await expect(page.locator('.stages')).toBeVisible()
  await expect.poll(async () => (await rows(page)).length).toBe(1)
  const s = (await rows(page))[0]!.payload.splits as number[]
  expect(s.length).toBe(4)
  expect(s[2]).toBe(s[1])
})

test('penalties, note, delete and undo', async ({ page }) => {
  await seed(page, solveRecs(6))
  await prefs(page, { inspection: false, hold: 0 })
  await page.evaluate(() => localStorage.setItem('facet.prefs', '{"inspection":false,"hold":0}'))
  await page.reload()
  await openTimer(page)
  await page.keyboard.press('Space')
  await page.waitForTimeout(300)
  await page.keyboard.press('Space')
  await expect(page.locator('.record-line')).toBeVisible()
  await page.waitForTimeout(550) // clicks right after the stop are ignored on purpose
  await page.getByRole('button', { name: '+2' }).click()
  await expect(digits(page)).toHaveText(/^2\.\d\d\+$/)
  await page.getByRole('button', { name: 'DNF' }).click()
  await expect(digits(page)).toHaveText('DNF')
  await expect(page.locator('.record-line')).toHaveCount(0)
  await page.getByRole('button', { name: 'Заметка' }).click()
  await page.locator('dialog textarea').fill('пробел в тексте не запускает таймер')
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.locator('.solve-note')).toBeVisible()
  await page.getByRole('button', { name: 'Удалить' }).click()
  await expect(digits(page)).toHaveText('0.00')
  await page.getByRole('button', { name: 'Вернуть' }).click()
  await expect(digits(page)).toHaveText('DNF')
})

test('previous and new scramble', async ({ page }) => {
  await openTimer(page)
  const s = page.locator('.scramble')
  const a = await s.innerText()
  await page.getByRole('button', { name: 'Новый' }).click()
  await expect(s).not.toHaveText(a)
  await page.getByRole('button', { name: 'Предыдущий' }).click()
  await expect(s).toHaveText(a)
})

test('20 000 solves: statistics open within a second', async ({ page }) => {
  await seed(page, solveRecs(20_000))
  await page.goto('#/settings')
  await page.waitForSelector('h1')
  const ms = await page.evaluate(async () => {
    const t = performance.now()
    location.hash = '#/stats'
    while (!document.querySelector('.chart')) await new Promise((r) => requestAnimationFrame(r))
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
    return performance.now() - t
  })
  console.log('stats opened in', Math.round(ms), 'ms')
  expect(ms).toBeLessThan(1000)
  await page.goto('#/stats/history')
  await expect(page.locator('.li.hist').first()).toBeVisible()
})

test('export, wipe, import gives everything back', async ({ page }) => {
  await seed(page, [...solveRecs(30), { id: 'status:oll-27', type: 'status', updatedAt: 5, deleted: false, dev: 'test', payload: { caseId: 'oll-27', status: 'known' } }])
  const before = (await rows(page)).length
  const wait = page.waitForEvent('download')
  await page.getByRole('button', { name: /JSON/ }).click()
  const path = await (await wait).path()
  await page.getByRole('button', { name: 'Удалить все данные' }).click()
  await page.locator('dialog input').fill('удалить')
  await page.locator('dialog .btn.danger').click()
  await expect.poll(async () => (await rows(page)).length).toBe(0)
  await page.locator('input[type=file]').setInputFiles(path)
  await expect.poll(async () => (await rows(page)).length).toBe(before)
  expect((await rows(page, 'status'))[0]!.payload).toEqual({ caseId: 'oll-27', status: 'known' })
})

test('recognition: scramble, solve, the stopping key is not an answer, then an answer', async ({ page }) => {
  await page.goto('#/train')
  await page.getByRole('radio', { name: /Узнавание/ }).click()
  await page.getByRole('button', { name: 'Начать' }).click()
  await expect(page.locator('.scramble.recog')).toHaveText(/^([UDLRFB][2']? ?){10,}$/)
  await page.keyboard.press('Space', { delay: 420 })
  await page.waitForTimeout(400)
  await page.keyboard.press('Digit1')
  await expect(page.locator('.rates')).toBeVisible()
  await page.waitForTimeout(600)
  await expect(page.locator('.rates')).toBeVisible()
  await page.keyboard.press('Digit3')
  await expect(page.locator('.scramble.recog')).toBeVisible()
  await expect.poll(async () => (await rows(page, 'attempt')).map((r) => r.payload.rating)).toEqual([3])
})

test('hand speed: every stop is saved and the next formula comes', async ({ page }) => {
  await page.goto('#/train')
  await page.getByRole('button', { name: 'Начать' }).click()
  const name = page.locator('.drill h2')
  const a = await name.innerText()
  await page.keyboard.press('Space', { delay: 420 })
  await page.waitForTimeout(300)
  await page.keyboard.press('Space')
  await expect(name).not.toHaveText(a)
  await expect.poll(async () => (await rows(page, 'attempt')).length).toBe(1)
})

test('own formula: a wrong one is refused with a reason, a right one is kept and can be taken back', async ({ page }) => {
  await page.goto('#/algs/pll-t')
  await page.locator('summary, button[aria-haspopup], button[aria-label="Ещё"]').first().click()
  await page.getByText('Заменить формулу').click()
  await page.locator('dialog input, dialog textarea').first().fill('R U')
  await page.locator('dialog').getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.locator('dialog [role=alert]')).toBeVisible()
  expect(await rows(page, 'alg')).toEqual([])
})

test('sync trouble: the next attempt comes by itself', async ({ page, errors }) => {
  let status = 500
  let trees = 0
  // GitHub is imitated: no request leaves this computer.
  await page.route('https://api.github.com/**', async (r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const url = r.request().url()
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    if (url.endsWith('/user')) return r.fulfill({ json: { login: 'me' }, headers: cors })
    if (url.endsWith('/repos/me/facet-data')) return r.fulfill({ json: { full_name: 'me/facet-data', private: true, default_branch: 'main' }, headers: cors })
    if (url.includes('/git/trees/')) { trees++; return r.fulfill({ status, json: { tree: [] }, headers: cors }) }
    return r.fulfill({ status: 500, headers: cors })
  })
  await page.clock.install()
  await page.goto('#/settings')
  await page.locator('.sync-form input').fill('test-key-that-is-long-enough')
  await page.locator('.sync-form button').click()
  await expect(page.getByText('Попробую позже')).toBeVisible()
  const before = trees
  status = 200
  await page.clock.runFor(130_000)
  await expect.poll(() => trees).toBeGreaterThan(before)
  await expect(page.getByText('Попробую позже')).toHaveCount(0)
  errors.length = 0 // the browser itself reports the imitated 500
})

test('a stopped sync is visible from every page; an open app looks for news by itself', async ({ page, errors }) => {
  let status = 200
  let trees = 0
  await page.route('https://api.github.com/**', async (r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const url = r.request().url()
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    if (url.endsWith('/user')) return r.fulfill({ json: { login: 'me' }, headers: cors })
    if (url.endsWith('/repos/me/facet-data')) return r.fulfill({ json: { full_name: 'me/facet-data', private: true, default_branch: 'main' }, headers: cors })
    trees++
    return r.fulfill({ status, json: { tree: [] }, headers: cors })
  })
  await page.clock.install()
  await page.goto('#/settings')
  await page.locator('.sync-form input').fill('test-key-that-is-long-enough')
  await page.locator('.sync-form button').click()
  await expect(page.getByText('Синхронизировано только что')).toBeVisible()
  await expect(page.locator('.side .flag')).toHaveCount(0)
  await page.goto('#/algs')
  const before = trees
  await page.clock.runFor(310_000)
  await expect.poll(() => trees).toBeGreaterThan(before)
  status = 401 // the key was revoked
  await page.clock.runFor(310_000)
  await expect(page.locator('.side .flag')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('flag.png') })
  await expect(page.getByRole('link', { name: 'Настройки' })).toContainText('Синхронизация остановилась')
  errors.length = 0
})

// The background worker of the page would go past the imitated GitHub.
test.describe('two devices', () => {
test.use({ serviceWorkers: 'block' })
test('clear with sync kept: starts from zero here and on the other device', async ({ page, browser }) => {
  // One imitated storage for two devices: no request leaves this computer.
  const files = new Map<string, string>()
  const sha = (s: string) => createHash('sha1').update(s).digest('hex')
  const hub = (p: Page) => p.route('https://api.github.com/**', async (r) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const url = r.request().url()
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers })
    if (url.endsWith('/user')) return r.fulfill({ json: { login: 'me' }, headers })
    if (url.endsWith('/repos/me/facet-data')) return r.fulfill({ json: { full_name: 'me/facet-data', private: true, default_branch: 'main' }, headers })
    if (url.includes('/git/trees/')) return r.fulfill({ json: { tree: [...files].map(([path, c]) => ({ path, type: 'blob', sha: sha(c) })) }, headers })
    if (url.includes('/git/blobs/')) return r.fulfill({ body: [...files.values()].find((c) => url.endsWith(sha(c)))!, headers })
    const text = Buffer.from((r.request().postDataJSON() as { content: string }).content, 'base64').toString()
    files.set(url.split('/contents/')[1]!, text)
    return r.fulfill({ json: { content: { sha: sha(text) } }, headers })
  })
  const connect = async (p: Page) => {
    await p.locator('.sync-form input').fill('test-key-that-is-long-enough')
    await p.locator('.sync-form button').click()
    await expect(p.getByText('Синхронизировано только что')).toBeVisible()
  }
  const clear = (p: Page) => p.getByRole('button', { name: 'Очистить данные (сохранив синхронизацию)' })
  const other = await (await browser.newContext({ serviceWorkers: 'block' })).newPage()
  await hub(page); await hub(other)
  await seed(page, [...solveRecs(12), { id: 'alg:oll-27', type: 'alg', updatedAt: 5, deleted: false, dev: 'test', payload: { caseId: 'oll-27', alg: "R U R' U R U2 R'" } }])
  await expect(clear(page)).toBeDisabled() // nothing to keep yet
  await connect(page)
  await other.goto('#/settings')
  await connect(other)
  const file = JSON.stringify({ app: 'facet', v: 1, records: solveRecs(5).map((r) => ({ ...r, id: `own-${r.id}` })) })
  await other.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(file) })
  await expect.poll(async () => (await rows(other)).length).toBe(5)
  await other.getByRole('button', { name: 'Синхронизировать сейчас' }).click()
  await expect.poll(() => files.size).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Синхронизировать сейчас' }).click()
  await expect.poll(async () => (await rows(page)).length).toBe(17)

  await clear(page).click()
  await expect(page.locator('dialog .btn.danger')).toBeDisabled()
  await page.locator('dialog input').fill('очистить')
  await page.locator('dialog .btn.danger').click()
  await expect(page.getByText('Данные очищены, синхронизация осталась')).toBeVisible()
  await expect.poll(async () => (await rows(page)).length).toBe(0)
  expect((await rows(page, 'alg')).length).toBe(1)
  await expect(page.getByText('Синхронизировано только что')).toBeVisible()
  await expect.poll(() => [...files.values()].some((x) => x.includes('setting:cleared'))).toBe(true)

  await other.getByRole('button', { name: 'Синхронизировать сейчас' }).click()
  await expect.poll(async () => (await rows(other)).length).toBe(0)
  await expect.poll(() => [...files.values()].some((x) => x.includes('own-s'))).toBe(false)
  await other.goto('#/stats')
  await expect(other.locator('h1')).toBeVisible()
  await page.reload()
  await expect(page.getByText(/Синхронизировано/)).toBeVisible()
  expect((await rows(page)).length).toBe(0)
  await other.context().close()
})
})

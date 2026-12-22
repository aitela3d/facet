import { describe, expect, it } from 'vitest'
import { DNF, average, best, currentAverage, deviation, formatCs, formatMs, formatSolve, freshRecords, mean, recordIndexes, rollingAverage, stageTimes, summarize, toCs, trimOf, worstStage } from '../src/store/stats'

const s = (...xs: number[]) => xs.map((x) => (x === DNF ? DNF : Math.round(x * 100)))

describe('averages, counted by hand', () => {
  it('ao5 drops best and worst', () => {
    // 12 + 13 + 14 = 39 → 13.00
    expect(average(s(10, 12, 13, 14, 20))).toBe(1300)
    // (12.34 + 13.45 + 14.57) / 3 = 13.4533 → 13.45
    expect(average(s(14.57, 9.99, 12.34, 30, 13.45))).toBe(1345)
    // (10.00 + 10.00 + 10.01) / 3 = 10.0033 → 10.00; (10.00 + 10.01 + 10.01) / 3 → 10.01
    expect(average(s(9, 10, 10, 10.01, 11))).toBe(1000)
    expect(average(s(9, 10, 10.01, 10.01, 11))).toBe(1001)
  })
  it('+2 is added to the time', () => {
    expect(toCs({ ms: 12349, penalty: 2 })).toBe(1434)
    const cs = [{ ms: 10000, penalty: 0 }, { ms: 11000, penalty: 2 }, { ms: 12000, penalty: 0 }, { ms: 14000, penalty: 0 }, { ms: 20000, penalty: 0 }].map((x) => toCs(x as never))
    // 10 and 20 go away: (13 + 12 + 14) / 3 = 13.00
    expect(average(cs)).toBe(1300)
  })
  it('one DNF is the worst result, two make the average DNF', () => {
    expect(average(s(10, 12, DNF, 14, 13))).toBe(1300)
    expect(average(s(10, 12, DNF, 14, DNF))).toBe(DNF)
    const eleven = Array.from({ length: 11 }, (_, i) => 10 + i)
    // without 10 and DNF: 11..20, mean 15.5
    expect(average(s(...eleven, DNF))).toBe(1550)
    expect(average(s(...eleven.slice(1), DNF, DNF))).toBe(DNF)
  })
  it('ao50 drops 3 from each side, ao100 drops 5', () => {
    expect([trimOf(5), trimOf(12), trimOf(50), trimOf(100)]).toEqual([1, 1, 3, 5])
    const x50 = Array.from({ length: 50 }, (_, i) => i + 1) // 4..47, mean 25.5
    expect(average(s(...x50))).toBe(2550)
    expect(average([...s(...x50.slice(0, 47)), DNF, DNF, DNF])).toBe(2550)
    expect(average([...s(...x50.slice(0, 46)), DNF, DNF, DNF, DNF])).toBe(DNF)
    const x100 = Array.from({ length: 100 }, (_, i) => i + 1)
    expect(average(s(...x100))).toBe(5050)
    expect(average([...s(...x100.slice(0, 95)), DNF, DNF, DNF, DNF, DNF])).toBe(5050)
    expect(average([...s(...x100.slice(0, 94)), DNF, DNF, DNF, DNF, DNF, DNF])).toBe(DNF)
  })
  it('not enough solves gives a dash, not a zero', () => {
    expect(currentAverage(s(1, 2, 3, 4), 5)).toBeNull()
    expect(formatCs(currentAverage([], 5))).toBe('—')
    expect(mean([])).toBeNull()
    expect(mean([DNF, DNF])).toBeNull()
    expect(deviation([1000])).toBeNull()
    expect(summarize([])).toMatchObject({ count: 0, best: null, mean: null, sd: null })
  })
  it('mean ignores DNF', () => expect(mean(s(10, DNF, 20))).toBe(1500))
  it('rolling average equals the plain one everywhere', () => {
    let seed = 5
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const cs = Array.from({ length: 400 }, () => (rnd() < 0.05 ? DNF : Math.floor(1000 + rnd() * 2000)))
    for (const n of [5, 12, 50, 100]) {
      const fast = rollingAverage(cs, n)
      cs.forEach((_, i) => expect(fast[i]).toBe(i + 1 < n ? null : average(cs.slice(i + 1 - n, i + 1))))
    }
  })
  it('recounts after a deletion or a correction', () => {
    const cs = s(10, 12, 13, 14, 20)
    expect(best(cs)).toBe(1000)
    expect(best(cs.slice(1))).toBe(1200)
    expect(currentAverage(cs.slice(1), 5)).toBeNull()
    const fixed = [...cs]
    fixed[4] = DNF
    expect(currentAverage(fixed, 5)).toBe(1300)
  })
  it('records', () => {
    expect(recordIndexes(s(20, 21, 18, DNF, 18, 17))).toEqual([0, 2, 5])
    expect(freshRecords(s(20))).toEqual([])
    expect(freshRecords(s(20, 19))).toEqual(['single'])
    expect(freshRecords(s(20, 20, 20, 20, 20, 19))).toEqual(['single'])
    expect(freshRecords(s(20, 20, 20, 20, 21, 19, 19))).toEqual([5])
  })
  it('20 000 solves are summarised quickly', () => {
    const cs = Array.from({ length: 20000 }, (_, i) => 1500 + ((i * 7919) % 1500))
    const t = performance.now()
    summarize(cs)
    expect(performance.now() - t).toBeLessThan(400)
  })
})

describe('formats', () => {
  it('cuts, never rounds up', () => {
    expect(formatMs(12349)).toBe('12.34')
    expect(formatMs(59999)).toBe('59.99')
    expect(formatMs(60000)).toBe('1:00.00')
    expect(formatMs(3723450)).toBe('1:02:03.45')
    expect(formatSolve({ ms: 12340, penalty: 2 })).toBe('14.34+')
    expect(formatSolve({ ms: 12340, penalty: 'DNF' })).toBe('DNF')
  })
})

describe('stages', () => {
  it('finds where most time is lost', () => {
    const t = stageTimes([4000, 23200, 28000, 34500])
    expect(t).toEqual([4000, 19200, 4800, 6500])
    expect(worstStage(t, 30)).toEqual({ stage: 'f2l', lossMs: 4200 })
    expect(worstStage([3000, 10000, 4000, 5000], 30)).toBeNull()
  })
})

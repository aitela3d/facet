import { describe, expect, it } from 'vitest'
import { IDLE, inspectionPenalty, step, type Config, type Finish, type TimerEvent } from '../src/timer/machine'

const run = (c: Config, events: [TimerEvent['type'], number][]) => {
  let s = IDLE
  const phases: string[] = []
  let finish: Finish | undefined
  for (const [type, at] of events) {
    const r = step(s, { type, at }, c)
    s = r.state
    finish = r.finish ?? finish
    phases.push(s.phase)
  }
  return { s, phases, finish }
}
const plain: Config = { inspection: false, hold: 300, stages: false }
const insp: Config = { ...plain, inspection: true }
const st: Config = { ...plain, stages: true }

describe('timer', () => {
  it('starts at release and stops at press', () => {
    const r = run(plain, [['down', 0], ['tick', 200], ['tick', 310], ['up', 1000], ['tick', 5000], ['down', 13345.6]])
    expect(r.phases).toEqual(['holding', 'holding', 'ready', 'running', 'running', 'stopped'])
    expect(r.finish).toEqual({ ms: 12345.6, penalty: 0 })
  })
  it('a short hold starts nothing; a hold without a single frame still counts', () => {
    expect(run(plain, [['down', 0], ['up', 299]]).s.phase).toBe('idle')
    expect(run(plain, [['down', 0], ['up', 300]]).s.phase).toBe('running')
    expect(run({ ...plain, hold: 0 }, [['down', 0], ['up', 1]]).s.phase).toBe('running')
  })
  it('inspection: a short press starts it, a hold ends it', () => {
    const r = run(insp, [['down', 0], ['up', 80], ['down', 8000], ['up', 8100], ['down', 9000], ['tick', 9400], ['up', 10000], ['down', 20000]])
    expect(r.phases).toEqual(['pressed', 'inspecting', 'holding', 'inspecting', 'holding', 'ready', 'running', 'stopped'])
    expect(r.finish).toEqual({ ms: 10000, penalty: 0 })
  })
  it('late start: +2 after 15 s, DNF after 17 s', () => {
    expect([15000, 15001, 17000, 17001].map(inspectionPenalty)).toEqual([0, 2, 2, 'DNF'])
    const late = (at: number) => run(insp, [['down', 0], ['up', 0], ['down', at - 500], ['up', at], ['down', at + 9000]]).finish
    expect(late(15500)).toEqual({ ms: 9000, penalty: 2 })
    expect(late(17500)).toEqual({ ms: 9000, penalty: 'DNF' })
  })
  it('escape cancels at any moment', () => {
    for (const n of [1, 2, 3, 4]) {
      const r = run(insp, [...([['down', 0], ['up', 10], ['down', 500], ['up', 900]] as [TimerEvent['type'], number][]).slice(0, n), ['cancel', 1000]])
      expect(r.s.phase).toBe('idle')
      expect(r.finish).toBeUndefined()
    }
  })
  it('a second tap right after the stop starts nothing', () => {
    const r = run({ ...plain, hold: 0 }, [['down', 0], ['up', 1], ['down', 5000], ['up', 5050], ['down', 5200], ['up', 5250]])
    expect(r.s.phase).toBe('idle')
  })
  it('stages: four presses', () => {
    const r = run(st, [['down', 0], ['up', 1000], ['down', 5000], ['up', 5050], ['down', 20000], ['down', 25000], ['down', 31000]])
    expect(r.finish).toEqual({ ms: 30000, penalty: 0, splits: [4000, 19000, 24000, 30000] })
  })
  it('stages: a double press skips a stage and does not add time', () => {
    const oll = run(st, [['down', 0], ['up', 1000], ['down', 5000], ['down', 20000], ['down', 20200], ['down', 26000]])
    expect(oll.finish).toEqual({ ms: 25000, penalty: 0, splits: [4000, 19000, 19000, 25000] })
    const pll = run(st, [['down', 0], ['up', 1000], ['down', 5000], ['down', 20000], ['down', 25000], ['down', 25200]])
    expect(pll.finish).toEqual({ ms: 24000, penalty: 0, splits: [4000, 19000, 24000, 24000] })
  })
})

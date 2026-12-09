// A step is logged once, when it ends. The live window counts only the share of its output that was
// generated inside the window, so a long step can never read faster than it really ran.

import { assert, describe, test } from 'orca/testing'
import { computeRates, outInWindow, windowThroughput, type RateEvent } from './rates.ts'
import { computeStreamRates, StreamRates } from './streamrates.ts'

const now = 2_000_000_000
const step = (start: number, end: number, out: number): RateEvent => ({ tStartMs: now + start, tEndMs: now + end, out, coarse: false })
const reference = (lists: RateEvent[][], at = now, working = 1) =>
  computeRates({ streams: lists.map((events) => ({ events })), nowMs: at, workingCount: working, workingSinceMs: working ? now - 600_000 : null })
const bucketed = (lists: RateEvent[][], at = now, working = 1) => {
  const states = lists.map((events) => {
    const s = new StreamRates()
    for (const e of events) s.add({ ...e }, at)
    return s
  })
  return { states, rates: computeStreamRates(states, at, working, working ? now - 600_000 : null) }
}
const round1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10)

describe('Live window counts the share of a step generated inside it', () => {
  test('a 111.6 s thinking step of 12,090 tokens reads 108.3 tok/s, not 1,209', () => {
    const long = [[step(-111_600, 0, 12_090)]]
    const r = reference(long)
    assert.equal(round1(r.tps), 108.3)
    assert.equal(round1(r.live), 108.3)
    assert.equal(round1(r.peak), 108.3)
    const b = bucketed(long).rates
    assert.deepEqual([round1(b.tps), round1(b.live), round1(b.peak)], [108.3, 108.3, 108.3])
  })

  test('a single stream of back-to-back steps never reads above its fastest step', () => {
    // 100 s at 100 tok/s, then 8 s at 100 tok/s: the old sum gave (10,000 + 800) / 10 = 1,080.
    const steps = [[step(-109_000, -9000, 10_000), step(-8000, 0, 800)]]
    assert.equal(reference(steps).tps, 90) // 1 s of the long step + 8 s of the short one, over 10 s
    assert.equal(bucketed(steps).rates.tps, 90)
    assert.equal(reference(steps).peak, 100)
  })

  test('short steps inside the window are unchanged', () => {
    assert.equal(outInWindow(now - 3000, now, 600, now - 10_000), 600)
    assert.equal(windowThroughput([[step(-3000, 0, 600)]], now, now).tps, 200)
    assert.equal(windowThroughput([[step(-10_000, -2000, 300)], [step(-9000, -1000, 210)], [step(-9000, 0, 90)]], now, now).tps, 60)
  })

  test('while working, the hero stays at the window of the newest step instead of sinking and jumping back', () => {
    const steps = [[step(-3000, 0, 300)]]
    for (const later of [0, 2000, 5000, 9900, 10_100, 25_000]) {
      const r = reference(steps, now + later)
      assert.equal(r.tps, 100, `reference at +${later} ms`)
      assert.equal(bucketed(steps, now + later).rates.tps, 100, `bucketed at +${later} ms`)
    }
    // The pure window at `now` still decays to exactly 0.
    assert.equal(reference(steps, now + 5000).live, 37.5)
    assert.equal(reference(steps, now + 10_100).live, 0)
  })

  test('parallel streams still add up, each clipped to the window', () => {
    const lists = [[step(-60_000, 0, 6000)], [step(-4000, -1000, 300)]]
    // 10 s of the parent at 100 tok/s (1,000) + the whole child step (300), over 10 s.
    assert.equal(reference(lists).tps, 130)
    assert.equal(bucketed(lists).rates.tps, 130)
  })

  test('steps that end in the same millisecond keep their own start times', () => {
    const lists = [[step(-40_000, -500, 3950), step(-2500, -500, 100), step(-400, 0, 40)]]
    const r = reference(lists)
    assert.equal(r.tps, (950 + 100 + 40) / 10)
    assert.equal(bucketed(lists).rates.tps, r.tps)
  })

  test('a long step keeps its own share when many short steps end in its millisecond', () => {
    const lists = [[step(-100_000, 0, 10_000), ...Array.from({ length: 40 }, () => step(-1000, 0, 10))]]
    assert.equal(reference(lists).tps, 140)
    assert.equal(bucketed(lists).rates.tps, 140)
  })

  test('an amended long step moves its share with it', () => {
    const s = new StreamRates()
    const e = { ...step(-50_000, -6000, 4400) }
    s.add(e, now)
    const short = { ...step(-6000, -6000, 5) }
    s.add(short, now) // shares the millisecond, then the long step grows away from it
    const oldEnd = e.tEndMs
    const oldOut = e.out
    e.tEndMs = now
    e.out = 5000
    s.amend(e, oldEnd, oldOut, now)
    const expected = reference([[e, short]])
    assert.equal(expected.tps, (1000 + 5) / 10)
    assert.equal(computeStreamRates([s], now, 1, now - 600_000).tps, expected.tps)
  })

  test('a restart restores the same reading for a long step', () => {
    const { states } = bucketed([[step(-111_600, -3000, 12_090)]])
    const restored = new StreamRates()
    restored.restore(JSON.parse(JSON.stringify(states[0].toCheckpoint(now))))
    const before = computeStreamRates(states, now, 1, now - 600_000)
    const after = computeStreamRates([restored], now, 1, now - 600_000)
    assert.deepEqual([round1(after.tps), round1(after.live)], [round1(before.tps), round1(before.live)])
    assert.equal(round1(before.tps), 111.3) // 12,090 over 108.6 s
  })

  test('a restart keeps every step a 10 s window can reach, also across streams and shared milliseconds', () => {
    const cases: RateEvent[][][] = [
      [[step(-100_000, 0, 10_000), step(-1000, 0, 1000)]],
      [[step(-100_000, -5000, 9500), step(-5040, -4990, 1000), step(-1000, 0, 100)]],
      [[step(-14_950, -14_925, 500), step(-12_000, -11_990, 10)], [step(-5000, -4950, 10)]],
      [[step(-12_500, -9500, 3000), step(-9500, -9500, 900), step(-1000, 0, 100)]]
    ]
    for (const [i, lists] of cases.entries()) {
      const want = reference(lists)
      const { states, rates } = bucketed(lists)
      const restored = states.map((s) => {
        const r = new StreamRates()
        r.restore(JSON.parse(JSON.stringify(s.toCheckpoint(now))))
        return r
      })
      const after = computeStreamRates(restored, now, 1, now - 600_000)
      assert.deepEqual([rates.tps, after.tps, after.live], [want.tps, want.tps, want.live], `case ${i}`)
    }
  })

  test('a clock that moves back behind the newest step still finds the older valid one', () => {
    const lists = [[step(-5000, -1000, 400), step(0, 2000, 50)]]
    const s = new StreamRates()
    for (const e of lists[0]) s.add({ ...e }, now)
    const want = reference(lists, now - 1000)
    assert.equal(want.tps, 100)
    assert.equal(computeStreamRates([s], now - 1000, 1, now - 600_000).tps, 100)
  })

  test('a held window is computed once however often the clock is read', () => {
    const s = new StreamRates()
    s.add({ ...step(-60_000, 0, 6000) }, now)
    const first = s.window(now, now + 1)
    assert.equal(s.window(now, now + 5000), first)
    assert.equal(first.eff, 1000)
  })

  test('random long and short steps: bucketed windows equal the raw reference', () => {
    let seed = 12345
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    for (let round = 0; round < 300; round++) {
      const lists: RateEvent[][] = []
      const streams = 1 + Math.floor(rnd() * 3)
      for (let k = 0; k < streams; k++) {
        const events: RateEvent[] = []
        let end = -Math.floor(rnd() * 4000)
        const count = 1 + Math.floor(rnd() * 12)
        for (let i = 0; i < count && end > -32_000; i++) {
          const dur = rnd() < 0.35 ? 12_000 + Math.floor(rnd() * 150_000) : Math.floor(rnd() * 4000)
          events.push(step(end - dur, end, 1 + Math.floor(rnd() * 9000)))
          end -= rnd() < 0.2 ? 0 : dur + Math.floor(rnd() * 3000) // sometimes the same end millisecond
        }
        // Arrival order is not end order.
        lists.push(events.sort(() => rnd() - 0.5))
      }
      for (const later of [0, 1500, 9000, 12_000]) {
        const want = reference(lists, now + later)
        const states = lists.map((events) => {
          const s = new StreamRates()
          for (const e of events) s.add({ ...e }, now)
          return s
        })
        const got = computeStreamRates(states, now + later, 1, now - 600_000)
        assert.deepEqual([got.tps, got.live, got.mode], [want.tps, want.live, want.mode], `round ${round} at +${later} ms`)
      }
    }
  })
})

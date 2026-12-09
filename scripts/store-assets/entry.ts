import * as fx from '../../src/fixtures.ts'
const q = new URLSearchParams(location.search)
const kind = q.get('fx') || 'live'
const now = Date.now()
const snap = kind === 'idle' ? fx.idleSnapshot(now) : kind === 'remote' ? fx.remoteSnapshot(now) : fx.liveSnapshot(now)
const off = () => () => undefined
;(window as any).orca = {
  locale: q.get('lang') || 'en',
  host: { has: () => false, call: async () => null },
  plugin: { request: () => new Promise(() => undefined), on: off },
  on: off,
  storage: { get: async (k: string) => (k === 'dev.fixture' ? snap : null), set: async () => undefined, delete: async () => undefined },
  files: {}
}
if (q.get('theme') === 'light') {
  const s = document.documentElement.style
  s.setProperty('--orca-foreground', '#18181b'); s.setProperty('--orca-background', '#ffffff'); s.setProperty('--orca-card', '#f4f4f5')
  s.setProperty('--orca-border', 'rgba(0,0,0,0.12)'); s.setProperty('--orca-accent', 'rgba(0,0,0,0.05)')
}
await import('../../src/panel-client.ts')

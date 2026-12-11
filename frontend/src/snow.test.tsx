// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Snow from './Snow'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SPAWN_INTERVAL_MS = 400
const MAX_FLAKES = 30

interface MediaQuery {
  matches: boolean
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

function matchMediaStub(matches: boolean): MediaQuery {
  const listeners = new Set<() => void>()
  return {
    matches,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }
}

let container: HTMLElement
let root: Root | null = null

beforeEach(() => {
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(() => {
  if (root !== null) {
    try {
      act(() => root?.unmount())
    } catch {
      // дерево могло уже размонтироваться после падения рендера
    }
  }
  root = null
  container.remove()
  vi.useRealTimers()
})

async function mountSnow(enabled: boolean): Promise<void> {
  await act(async () => {
    root = createRoot(container)
    root.render(<Snow enabled={enabled} />)
  })
}

async function rerenderSnow(enabled: boolean): Promise<void> {
  await act(async () => {
    root?.render(<Snow enabled={enabled} />)
  })
}

function flakeCount(): number {
  return document.querySelectorAll('.flake').length
}

test('enabled=false: снежинок нет', async () => {
  await mountSnow(false)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SPAWN_INTERVAL_MS * 5)
  })

  expect(flakeCount()).toBe(0)
})

test('enabled=true: снежинки появляются по таймеру', async () => {
  await mountSnow(true)

  expect(flakeCount()).toBe(0)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SPAWN_INTERVAL_MS * 3)
  })

  expect(flakeCount()).toBe(3)
})

test('спавн останавливается на MAX_FLAKES', async () => {
  await mountSnow(true)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SPAWN_INTERVAL_MS * (MAX_FLAKES + 5))
  })

  expect(flakeCount()).toBe(MAX_FLAKES)
})

test('переключение enabled=true на false: новые снежинки не спавнятся', async () => {
  await mountSnow(true)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SPAWN_INTERVAL_MS * 3)
  })
  const countBeforeDisable = flakeCount()
  expect(countBeforeDisable).toBeGreaterThan(0)

  await rerenderSnow(false)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SPAWN_INTERVAL_MS * 5)
  })

  expect(flakeCount()).toBeLessThanOrEqual(countBeforeDisable)
})

test('prefers-reduced-motion: reduce — снежинок нет', async () => {
  const stub = matchMediaStub(true)
  vi.stubGlobal('matchMedia', () => stub)

  await mountSnow(true)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SPAWN_INTERVAL_MS * 5)
  })

  expect(flakeCount()).toBe(0)
  vi.unstubAllGlobals()
})

import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'

const MAX_FLAKES = 30
const SPAWN_INTERVAL_MS = 400
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

interface Flake {
  id: number
  left: number
  drift: number
  duration: number
  color: 'cyan' | 'magenta'
  size: number
}

interface SnowProps {
  enabled: boolean
}

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const query = window.matchMedia(REDUCED_MOTION_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function getReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches
}

function createFlake(id: number): Flake {
  return {
    id,
    left: Math.random() * 100,
    drift: (Math.random() - 0.5) * 80,
    duration: 8 + Math.random() * 6,
    color: Math.random() < 0.5 ? 'cyan' : 'magenta',
    size: 8 + Math.random() * 6,
  }
}

// Общая подписка на prefers-reduced-motion: слушает change, читает matches.
// Экспортируется для мест за пределами снега (например, пульс «BRELLO AI»),
// чтобы JS-гейт и CSS-гейт читали один и тот же режим.
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false)
}

// Decorative snowfall layer. Flakes spawn only at the top edge while enabled,
// fall once, and are removed when their animation ends. Disabling stops spawning
// but lets flakes already on screen finish falling.
function Snow({ enabled }: SnowProps) {
  const [flakes, setFlakes] = useState<Flake[]>([])
  const nextId = useRef(0)
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    if (reducedMotion) setFlakes((prev) => (prev.length > 0 ? [] : prev))
  }, [reducedMotion])

  useEffect(() => {
    if (!enabled || reducedMotion) return
    const timer = window.setInterval(() => {
      setFlakes((prev) => {
        if (prev.length >= MAX_FLAKES) return prev
        nextId.current += 1
        return [...prev, createFlake(nextId.current)]
      })
    }, SPAWN_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [enabled, reducedMotion])

  function handleEnd(id: number) {
    setFlakes((prev) => prev.filter((f) => f.id !== id))
  }

  return (
    <div className="snow" aria-hidden="true">
      {!reducedMotion &&
        flakes.map((f) => (
          <span
            key={f.id}
            className={`flake flake-${f.color}`}
            style={
              {
                left: `${f.left}%`,
                width: `${f.size}px`,
                height: `${f.size}px`,
                '--drift': `${f.drift}px`,
                '--dur': `${f.duration}s`,
              } as CSSProperties
            }
            onAnimationEnd={() => handleEnd(f.id)}
          />
        ))}
    </div>
  )
}

export default memo(Snow)

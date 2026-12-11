/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import styles from './styles.css?raw'

// Тело правила с таким селектором; пустая строка, если правила нет.
function rule(selector: string): string {
  const css = styles.replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  return match?.[1] ?? ''
}

function declares(selector: string, declaration: string): boolean {
  return rule(selector)
    .split(';')
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .includes(declaration)
}

describe('ряд добавления внутри колонки', () => {
  it('форма может стать уже содержимого', () => {
    expect(declares('.inline-form', 'min-width: 0')).toBe(true)
  })

  it('поле занимает оставшуюся ширину и умеет сжиматься', () => {
    expect(declares('.inline-form .field', 'min-width: 0')).toBe(true)
    expect(declares('.inline-form .field', 'flex: 1 1 0')).toBe(true)
  })

  it('кнопка сохраняет ширину подписи', () => {
    expect(declares('.inline-form .quiet-button', 'flex: 0 0 auto')).toBe(true)
  })
})

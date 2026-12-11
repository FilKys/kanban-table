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

describe('ряд создания доски выровнен по высоте', () => {
  it('ряд создания центрирует содержимое по высоте', () => {
    expect(declares('.board-create', 'align-items: center')).toBe(true)
  })

  it('кнопка «Создать» без вертикального сдвига в ряду', () => {
    expect(declares('.board-create .primary-button', 'margin-top: 0')).toBe(true)
  })
})

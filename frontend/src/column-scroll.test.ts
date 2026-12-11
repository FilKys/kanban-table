/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import styles from './styles.css?raw'
import app from './App.tsx?raw'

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

describe('страница доски не листается', () => {
  it('.scene-board занимает экран и не выходит за него', () => {
    expect(declares('.scene-board', 'height: 100dvh')).toBe(true)
    expect(declares('.scene-board', 'max-height: 100dvh')).toBe(true)
    expect(declares('.scene-board', 'min-height: 0')).toBe(true)
    expect(declares('.scene-board', 'overflow: clip')).toBe(true)
    expect(declares('.scene-board', 'display: flex')).toBe(true)
    expect(declares('.scene-board', 'flex-direction: column')).toBe(true)
    expect(declares('.scene-board', 'padding-bottom: 24px')).toBe(true)
  })

  it('.scene-board .board-view растягивается и может сжиматься', () => {
    expect(declares('.scene-board .board-view', 'flex: 1 1 auto')).toBe(true)
    expect(declares('.scene-board .board-view', 'min-height: 0')).toBe(true)
    expect(declares('.scene-board .board-view', 'display: flex')).toBe(true)
    expect(declares('.scene-board .board-view', 'flex-direction: column')).toBe(true)
  })

  it('.scene-board .columns-row растягивается по вертикали и не листается', () => {
    expect(declares('.scene-board .columns-row', 'flex: 1 1 auto')).toBe(true)
    expect(declares('.scene-board .columns-row', 'min-height: 0')).toBe(true)
    expect(declares('.scene-board .columns-row', 'align-items: stretch')).toBe(true)
    expect(declares('.scene-board .columns-row', 'overflow-y: hidden')).toBe(true)
  })

  it('.scene-board .column — флекс-колонка без собственного скролла', () => {
    expect(declares('.scene-board .column', 'display: flex')).toBe(true)
    expect(declares('.scene-board .column', 'flex-direction: column')).toBe(true)
    expect(declares('.scene-board .column', 'min-height: 0')).toBe(true)
    // Колонка сама ничего не скроллит: ни overflow-y, ни overflow-hidden.
    expect(rule('.scene-board .column')).not.toContain('overflow')
  })

  it('.scene-board .card-list листается только внутри колонки', () => {
    expect(declares('.scene-board .card-list', 'flex: 1 1 auto')).toBe(true)
    expect(declares('.scene-board .card-list', 'min-height: 0')).toBe(true)
    expect(declares('.scene-board .card-list', 'overflow-y: auto')).toBe(true)
  })

  it('класс scene-board включается только для вида «доска»', () => {
    expect(app).toContain('view.kind === \'board\'')
    expect(app).toContain('scene-board')
  })
})

describe('ряд листается вбок', () => {
  it('.columns-row разрешает горизонтальный скролл', () => {
    expect(declares('.columns-row', 'overflow-x: auto')).toBe(true)
  })

  it('.scene-board .columns-row не задаёт горизонтальный скролл напрямую', () => {
    expect(rule('.scene-board .columns-row')).not.toContain('overflow-x')
  })
})

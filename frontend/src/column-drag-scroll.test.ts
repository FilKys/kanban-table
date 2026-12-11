/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import { canScroll } from './can-scroll'
import styles from './styles.css?raw'

// Тела всех правил, в список селекторов которых входит селектор (в том числе
// сгруппированных через запятую); пустая строка, если правил нет.
function rule(selector: string): string {
  const css = styles.replace(/\/\*[\s\S]*?\*\//g, '')
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matches = [
    ...css.matchAll(new RegExp(`(?:^|\\}|,)\\s*${escaped}\\s*\\{([^}]*)(?=\\})`, 'g')),
  ]
  return matches.map((match) => match[1]).join(';')
}

function declares(selector: string, declaration: string): boolean {
  return rule(selector)
    .split(';')
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .includes(declaration)
}

describe('перенос колонок без смещения страницы', () => {
  it('сцена обрезает горизонтальное переполнение через clip', () => {
    expect(declares('.scene', 'overflow-x: clip')).toBe(true)
    expect(declares('.scene', 'overflow-x: hidden')).toBe(false)
  })

  it('canScroll true только для ряда колонок и скроллящего элемента документа', () => {
    const row = { className: 'columns-row' } as HTMLElement
    const scene = { className: 'scene' } as HTMLElement
    const other = { className: 'top-bar' } as HTMLElement
    expect(canScroll(row)).toBe(true)
    expect(canScroll(document.scrollingElement!)).toBe(true)
    expect(canScroll(scene)).toBe(false)
    expect(canScroll(other)).toBe(false)
    expect(canScroll(document.body)).toBe(false)
  })
})

import { page } from '@vitest/browser/context'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from './App'
import type { Board, Column, Label } from './api'

// App сам ходит в /api/me глобальным fetch — подменяем его до монтирования.
// Ответ ok:false держит человека на входе, ok:true — вошедшим.
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
  if (path === '/api/me') {
    return new Response(null, { status: sessionOk ? 204 : 401 })
  }
  throw new Error(`неожиданный fetch: ${path}`)
})

let sessionOk = false
let root: Root | null = null
let container: HTMLElement | null = null

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return { ...actual, apiGet: vi.fn(), apiSend: vi.fn(), apiSendJson: vi.fn() }
})

vi.mock('./live', () => ({
  connectLive: vi.fn(() => ({ close: vi.fn() })),
}))

const { apiGet } = await import('./api')
const mockedGet = vi.mocked(apiGet)

function summary(id: string, name: string) {
  return { id, name, revision: 1 }
}

function wideBoard(columns: number): Board {
  const cols: Column[] = []
  for (let i = 0; i < columns; i++) {
    cols.push({ id: `col-${i}`, name: `Колонка ${i}`, position: i, cards: [] })
  }
  return { id: 'b-1', name: 'Доска', revision: 1, authorId: 'a-1', columns: cols }
}

const emptyLabels: Label[] = []

async function waitFor(selector: string): Promise<HTMLElement> {
  const started = Date.now()
  for (;;) {
    const el = document.querySelector(selector)
    if (el instanceof HTMLElement) return el
    if (Date.now() - started > 5000) {
      throw new Error(`в DOM не появился элемент ${selector} за 5 секунд`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

async function assertHeader(scene: HTMLElement, prefix: string): Promise<void> {
  const sceneRect = scene.getBoundingClientRect()
  const titleRect = (await waitFor('.screen-title')).getBoundingClientRect()
  const logoutRect = (await waitFor('.logout-button')).getBoundingClientRect()

  const titleCenter = (titleRect.left + titleRect.right) / 2
  const sceneCenter = (sceneRect.left + sceneRect.right) / 2
  expect(
    Math.abs(titleCenter - sceneCenter),
    `${prefix} «Brello» должен стоять по центру окна: центр заголовка ${titleCenter.toFixed(1)}, центр сцены ${sceneCenter.toFixed(1)}`,
  ).toBeLessThanOrEqual(8)

  const padding = parseFloat(getComputedStyle(scene).paddingRight)
  const sceneRightEdge = sceneRect.right - padding
  expect(
    Math.abs(logoutRect.right - sceneRightEdge),
    `${prefix} «Выйти» должен стоять у правого края сцены: край кнопки ${logoutRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
  ).toBeLessThanOrEqual(8)

  const titleVerticalCenter = (titleRect.top + titleRect.bottom) / 2
  const logoutVerticalCenter = (logoutRect.top + logoutRect.bottom) / 2
  expect(
    Math.abs(titleVerticalCenter - logoutVerticalCenter),
    `${prefix} заголовок и «Выйти» должны быть вровень по высоте: расхождение центров ${Math.abs(titleVerticalCenter - logoutVerticalCenter).toFixed(1)}px`,
  ).toBeLessThanOrEqual(6)
}

async function assertStageBackground(scene: HTMLElement, prefix: string): Promise<void> {
  const background = getComputedStyle(scene).backgroundImage
  expect(
    background,
    `${prefix} backgroundImage не должен быть none — стили не применились?`,
  ).not.toBe('none')
  expect(background, `${prefix} фон должен содержать радиальное свечение (radial-gradient)`).toContain(
    'radial-gradient',
  )
  expect(
    background,
    `${prefix} фон должен содержать маджента-свечение rgba(255, 43, 214, …), получено: ${background}`,
  ).toMatch(/rgba\(\s*255,\s*43,\s*214/)
  const normalized = background.replace(/\s+/g, ' ')
  for (const stop of ['5, 2, 10', '10, 4, 20', '18, 4, 28']) {
    expect(
      normalized,
      `${prefix} фон должен содержать стопы #05020a/#0a0414/#12041c (rgb ${stop}), получено: ${background}`,
    ).toContain(stop)
  }
}

function mountApp(): void {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  root.render(createElement(App))
}

beforeEach(() => {
  vi.clearAllMocks()
  window.fetch = fetchMock as typeof fetch
})

afterEach(() => {
  root?.unmount()
  root = null
  container?.remove()
  container = null
  sessionOk = false
})

describe('T006: фон сцены как у short-form .stage', () => {
  test('сцена входа: радиальное маджента-свечение, стопы #05020a/#0a0414/#12041c, сетка perspective(380px) rotateX(62deg)', async () => {
    mountApp()
    const scene = await waitFor('.login-scene')

    const background = getComputedStyle(scene).backgroundImage
    expect(background, 'backgroundImage сцены не должен быть none — стили не применились?').not.toBe('none')
    expect(background, 'фон сцены должен содержать радиальное свечение (radial-gradient)').toContain(
      'radial-gradient',
    )
    expect(
      background,
      `фон сцены должен содержать маджента-свечение rgba(255, 43, 214, …), получено: ${background}`,
    ).toMatch(/rgba\(\s*255,\s*43,\s*214/)
    const normalized = background.replace(/\s+/g, ' ')
    for (const stop of ['5, 2, 10', '10, 4, 20', '18, 4, 28']) {
      expect(
        normalized,
        `фон сцены должен содержать стоп short-form #05020a/#0a0414/#12041c (rgb ${stop}), получено: ${background}`,
      ).toContain(stop)
    }

    await assertStageBackground(scene, 'сцена входа:')

    const grid = getComputedStyle(scene, '::before')
    expect(grid.transform, 'псевдоэлемент сцены должен иметь transform перспективной сетки').not.toBe('none')
    // Chromium сериализует computed transform с округлением до 6 значащих цифр,
    // поэтому сравниваем компоненты с допуском, а не на точное равенство.
    const expected = new DOMMatrix('perspective(380px) rotateX(62deg)')
    const actual = new DOMMatrix(grid.transform)
    const components = ['m11', 'm22', 'm23', 'm32', 'm33', 'm34'] as const
    for (const component of components) {
      expect(
        Math.abs(expected[component] - actual[component]),
        `компонент ${component} сетки должен быть perspective(380px) rotateX(62deg) (${expected.toString()}), получено ${grid.transform}`,
      ).toBeLessThan(1e-5)
    }
  })

  test('сцены после входа (список досок и открытая доска): тот же фон с свечением и стопами', async () => {
    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/boards/b-1') return wideBoard(3) as never
      if (path === '/api/labels') return emptyLabels as never
      if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')

    const listScene = await waitFor('.scene.scene-app')
    await assertStageBackground(listScene, 'сцена списка досок:')

    const plate = await waitFor('.board-open')
    plate.click()
    const boardScene = await waitFor('.scene.scene-board')
    await assertStageBackground(boardScene, 'сцена открытой доски:')
  })
})

describe('T010: ряд колонок листается внутри окна', () => {
  test('узкий viewport, 8 колонок: ряд скроллится, страница нет, отступы ряда по 32px', async () => {
    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/boards/b-1') return wideBoard(8) as never
      if (path === '/api/labels') return emptyLabels as never
      if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')
    const plate = await waitFor('.board-open')
    plate.click()
    const row = await waitFor('.columns-row')

    // Сценарий приёмки 2: центровка шапки та же, что на списке досок (T012),
    // проверяем её и на открытой доске.
    const scene = await waitFor('.scene')
    await assertHeader(scene, 'на открытой доске')

    expect(
      row.scrollWidth,
      `ряд колонок должен быть шире окна, чтобы листаться (scrollWidth=${row.scrollWidth}, clientWidth=${row.clientWidth})`,
    ).toBeGreaterThan(row.clientWidth)

    // overflow: clip — сцена не скроллится сама (scrollLeft не меняется)…
    scene.scrollLeft = 50
    expect(
      scene.scrollLeft,
      `сцена не должна листаться вбок: overflow clip делает её нескроллируемой (scrollLeft остался ${scene.scrollLeft})`,
    ).toBe(0)
    // …и страница вместе с ней тоже (FR-008).
    window.scrollTo(100, 0)
    expect(window.scrollX, `страница не должна листаться вбок: scrollX=${window.scrollX}`).toBe(0)

    const style = getComputedStyle(row)
    const left = parseFloat(style.paddingLeft)
    const right = parseFloat(style.paddingRight)
    expect(left, `у ряда колонок слева должен быть отступ 32px, получено ${left}px`).toBe(32)
    expect(
      right,
      `у ряда колонок справа должен быть такой же отступ, как слева (32px), получено ${right}px`,
    ).toBe(32)

    // Главная проверка: сам ряд реально листается внутри окна.
    row.scrollLeft = 0
    expect(row.scrollLeft, 'ряд в начале должен иметь scrollLeft = 0').toBe(0)

    // Зазор слева меряем в начале прокрутки, пока первая колонка видна.
    const startSceneRect = scene.getBoundingClientRect()
    const firstRect = (document.querySelector('.column') as HTMLElement).getBoundingClientRect()
    const leftGap = firstRect.left - (startSceneRect.left + left)

    row.scrollLeft = 400
    expect(
      row.scrollLeft,
      `ряд должен реально листаться: после row.scrollLeft = 400 scrollLeft=${row.scrollLeft}`,
    ).toBeGreaterThan(0)

    // Последняя колонка должна становиться видимой в конце прокрутки.
    row.scrollLeft = row.scrollWidth
    const endSceneRect = scene.getBoundingClientRect()
    const columns = document.querySelectorAll('.column')
    const lastColumn = columns[columns.length - 1] as HTMLElement
    const lastRect = lastColumn.getBoundingClientRect()
    expect(
      lastRect.right,
      `последняя колонка должна стать видимой в конце прокрутки: right=${lastRect.right}, правый край сцены ${endSceneRect.right}`,
    ).toBeLessThanOrEqual(endSceneRect.right + 1)

    // Равные концевые отступы: зазор слева в начале = зазору справа в конце.
    const rightGap = endSceneRect.right - right - lastRect.right
    expect(
      Math.abs(leftGap - rightGap),
      `концевые зазоры должны совпадать: левый ${leftGap.toFixed(1)}px, правый ${rightGap.toFixed(1)}px`,
    ).toBeLessThan(2)

    // После всех попыток страница и сцена не сдвинулись.
    expect(window.scrollX, `страница не должна листаться вбок: scrollX=${window.scrollX}`).toBe(0)
    expect(
      scene.scrollLeft,
      `сцена не должна листаться вбок: scrollLeft=${scene.scrollLeft}`,
    ).toBe(0)
  })
})

describe('T012: «Brello» по центру, «Выйти» справа, вровень по высоте', () => {
  test('список досок: центр заголовка = центр окна, «Выйти» у правого края, вертикальные центры совпадают', async () => {
    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')

    const scene = await waitFor('.scene')
    await assertHeader(scene, '')
  })
})

describe('FR-007: «Снег» на входе в правом верхнем углу сцены', () => {
  test('сцена входа: кнопка снега прижата к верхнему правому углу', async () => {
    await page.viewport(900, 700)
    mountApp()
    const scene = await waitFor('.login-scene')

    const sceneRect = scene.getBoundingClientRect()
    const toggleRect = (await waitFor('.snow-toggle')).getBoundingClientRect()

    const paddingTop = parseFloat(getComputedStyle(scene).paddingTop)
    expect(
      toggleRect.top,
      `«Снег» должен стоять у верхнего края сцены (top сцены + padding = ${(sceneRect.top + paddingTop).toFixed(1)}), получено top=${toggleRect.top.toFixed(1)}`,
    ).toBeLessThanOrEqual(sceneRect.top + 40)

    // Tolerance mirrors short-form's .snow-toggle { right: 12px } inset (FR-004/FR-007 values come from short-form).
    // The toggle is absolutely positioned against the scene's border box, so measure from sceneRect.right.
    const rightInset = sceneRect.right - toggleRect.right
    expect(
      rightInset,
      `«Снег» должен быть у правого края сцены с отступом 12px из short-form: отступ ${rightInset.toFixed(1)}`,
    ).toBeGreaterThanOrEqual(9)
    expect(rightInset).toBeLessThanOrEqual(15)
  })
})

describe('переключатель снега в шапке приложений: слева от «Выйти» и кликабелен', () => {
  function mockSession(): void {
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/boards/b-1') return wideBoard(3) as never
      if (path === '/api/labels') return emptyLabels as never
      if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })
  }

  /** «Снег» стоит левее «Выйти» (тот же ряд или перенос вместе — важен только порядок). */
  async function assertSnowLeftOfLogout(prefix: string): Promise<void> {
    const snowRect = (await waitFor('.snow-toggle')).getBoundingClientRect()
    const logoutRect = (await waitFor('.logout-button')).getBoundingClientRect()
    expect(
      snowRect.right,
      `${prefix} «Снег» должен стоять левее «Выйти»: right «Снега» ${snowRect.right.toFixed(1)}, left «Выйти» ${logoutRect.left.toFixed(1)}`,
    ).toBeLessThanOrEqual(logoutRect.left)
  }

  test('список досок: «Снег» левее «Выйти», клик включает снег (aria-pressed=true, «Снег вкл»)', async () => {
    sessionOk = true
    mockSession()

    await page.viewport(900, 700)
    mountApp()
    await assertSnowLeftOfLogout('список досок:')

    const toggle = await waitFor('.snow-toggle')
    expect(
      toggle.textContent,
      'выключенный тумблер в шапке приложений должен называться «Снег выкл»',
    ).toBe('Снег выкл')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')

    toggle.click()
    const pressedToggle = await waitFor('.snow-toggle[aria-pressed="true"]')

    const pressed = pressedToggle.getAttribute('aria-pressed')
    expect(pressed, 'после клика aria-pressed тумблера должен стать true').toBe('true')
    expect(
      (await waitFor('.snow-toggle')).textContent,
      'после клика подпись тумблера должна стать «Снег вкл»',
    ).toBe('Снег вкл')

    // порядок сохраняется и во включённом состоянии
    await assertSnowLeftOfLogout('список досок со включённым снегом:')
  })

  test('открытая доска: «Снег» левее «Выйти»', async () => {
    sessionOk = true
    mockSession()

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.scene.scene-app')
    const plate = await waitFor('.board-open')
    plate.click()
    await waitFor('.columns-row')

    await assertSnowLeftOfLogout('открытая доска:')
  })
})

describe('узкая шапка при 360px: центровка заголовка и правый край кнопок сохраняются', () => {
  /** Заголовок по центру, «Снег» и «Выйти» у правого края, заголовок целиком виден.
   *  Кнопки могут уйти на вторую строку — проверяем только края, не общую строку. */
  async function assertNarrowHeader(scene: HTMLElement, prefix: string): Promise<void> {
    const sceneRect = scene.getBoundingClientRect()
    const titleRect = (await waitFor('.screen-title')).getBoundingClientRect()
    const snowRect = (await waitFor('.snow-toggle')).getBoundingClientRect()
    const logoutRect = (await waitFor('.logout-button')).getBoundingClientRect()

    const padding = parseFloat(getComputedStyle(scene).paddingRight)
    const sceneRightEdge = sceneRect.right - padding

    const titleCenter = (titleRect.left + titleRect.right) / 2
    const sceneCenter = (sceneRect.left + sceneRect.right) / 2
    expect(
      Math.abs(titleCenter - sceneCenter),
      `${prefix} «Brello» должен стоять по центру окна: центр заголовка ${titleCenter.toFixed(1)}, центр сцены ${sceneCenter.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    expect(
      Math.abs(snowRect.right - sceneRightEdge),
      `${prefix} «Снег» должен стоять у правого края сцены: край ${snowRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)
    expect(
      Math.abs(logoutRect.right - sceneRightEdge),
      `${prefix} «Выйти» должен стоять у правого края сцены: край ${logoutRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    expect(
      titleRect.left >= sceneRect.left && titleRect.right <= sceneRect.right,
      `${prefix} заголовок должен быть целиком виден в сцене: rect=[${titleRect.left.toFixed(1)}, ${titleRect.right.toFixed(1)}], сцена=[${sceneRect.left.toFixed(1)}, ${sceneRect.right.toFixed(1)}]`,
    ).toBe(true)
  }

  function mockSession(): void {
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/boards/b-1') return wideBoard(3) as never
      if (path === '/api/labels') return emptyLabels as never
      if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })
  }

  test('список досок при 360x700: шапка сходится, после ошибки выхода раскладка не ломается', async () => {
    sessionOk = true
    mockSession()

    await page.viewport(360, 700)
    mountApp()
    const scene = await waitFor('.scene')
    await assertNarrowHeader(scene, 'список досок:')

    // Ошибка выхода: DELETE /api/session отдаёт 500, человек остаётся на доске с баннером.
    window.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      if (path === '/api/session') {
        return new Response(null, { status: 500 })
      }
      return new Response(null, { status: 401 })
    }) as typeof fetch

    const logout = await waitFor('.logout-button')
    logout.click()
    const banner = await waitFor('.banner-error')
    expect(
      banner.textContent,
      'после неудачного выхода должен появиться баннер «Не удалось выйти»',
    ).toContain('Не удалось выйти')

    await assertNarrowHeader(scene, 'список досок после ошибки выхода:')
  })

  test('открытая доска при 360x700: та же узкая шапка', async () => {
    sessionOk = true
    mockSession()

    await page.viewport(360, 700)
    mountApp()
    await waitFor('.scene')
    const plate = await waitFor('.board-open')
    plate.click()

    const boardScene = await waitFor('.scene.scene-board')
    await assertNarrowHeader(boardScene, 'открытая доска:')
  })
})

// 620 — внутри media query (max-width: 630px), 360 — предельный узкий случай.
// 600 убрали: он дублирует покрытие 620 (media query применён, та же вторая строка)
// и 360 (уже покрыт отдельным describe с баннером ошибки выхода).
describe.each([620, 360])('узкая шапка при %dpx: перенос «Снег»/«Выйти» и целость «Brello»', (width) => {
  /** Центровка заголовка, правый край кнопок, вторая строка и непересечение с заголовком. */
  async function assertWrappedHeader(scene: HTMLElement, prefix: string): Promise<void> {
    const sceneRect = scene.getBoundingClientRect()
    const titleRect = (await waitFor('.screen-title')).getBoundingClientRect()
    const snowRect = (await waitFor('.snow-toggle')).getBoundingClientRect()
    const logoutRect = (await waitFor('.logout-button')).getBoundingClientRect()

    const titleCenter = (titleRect.left + titleRect.right) / 2
    const sceneCenter = (sceneRect.left + sceneRect.right) / 2
    expect(
      Math.abs(titleCenter - sceneCenter),
      `${prefix} «Brello» должен стоять по центру окна: центр заголовка ${titleCenter.toFixed(1)}, центр сцены ${sceneCenter.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    const padding = parseFloat(getComputedStyle(scene).paddingRight)
    const sceneRightEdge = sceneRect.right - padding

    expect(
      Math.abs(snowRect.right - sceneRightEdge),
      `${prefix} «Снег» должен стоять у правого края сцены: край ${snowRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)
    expect(
      Math.abs(logoutRect.right - sceneRightEdge),
      `${prefix} «Выйти» должен стоять у правого края сцены: край ${logoutRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    // Кнопки не должны перекрывать заголовок: либо кнопка правее заголовка,
    // либо кнопка целиком ниже его строки (перенос на вторую строку).
    for (const [name, rect] of [
      ['«Снег»', snowRect],
      ['«Выйти»', logoutRect],
    ] as const) {
      const separated = titleRect.right < rect.left || rect.top >= titleRect.bottom
      expect(
        separated,
        `${prefix} ${name} не должен пересекать «Brello»: заголовок [${titleRect.left.toFixed(1)}, ${titleRect.right.toFixed(1)}]x[${titleRect.top.toFixed(1)}, ${titleRect.bottom.toFixed(1)}], кнопка [${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}]x[${rect.top.toFixed(1)}, ${rect.bottom.toFixed(1)}]`,
      ).toBe(true)
    }

    // Внутри media query кнопки обязаны уйти на вторую строку шапки.
    for (const [name, rect] of [
      ['«Снег»', snowRect],
      ['«Выйти»', logoutRect],
    ] as const) {
      expect(
        rect.top >= titleRect.bottom,
        `${prefix} ${name} должен быть на второй строке (ниже «Brello»): top кнопки ${rect.top.toFixed(1)}, bottom заголовка ${titleRect.bottom.toFixed(1)}`,
      ).toBe(true)
    }
  }

  function mockSession(): void {
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/boards/b-1') return wideBoard(3) as never
      if (path === '/api/labels') return emptyLabels as never
      if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })
  }

  test(`список досок при ${width}x700: шапка сходится`, async () => {
    sessionOk = true
    mockSession()

    await page.viewport(width, 700)
    mountApp()
    const scene = await waitFor('.scene.scene-app')
    await assertWrappedHeader(scene, `список досок при ${width}px:`)
  })

  test(`открытая доска при ${width}x700: шапка сходится, после ошибки выхода раскладка не ломается`, async () => {
    sessionOk = true
    mockSession()

    await page.viewport(width, 700)
    mountApp()
    await waitFor('.scene.scene-app')
    const plate = await waitFor('.board-open')
    plate.click()
    const boardScene = await waitFor('.scene.scene-board')
    await waitFor('.columns-row')
    await assertWrappedHeader(boardScene, `открытая доска при ${width}px:`)

    // Ошибка выхода на открытой доске: DELETE /api/session отдаёт 500.
    window.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      if (path === '/api/session') {
        return new Response(null, { status: 500 })
      }
      return new Response(null, { status: 401 })
    }) as typeof fetch

    const logout = await waitFor('.logout-button')
    logout.click()
    const banner = await waitFor('.banner-error')
    expect(
      banner.textContent,
      'после неудачного выхода должен появиться баннер «Не удалось выйти»',
    ).toContain('Не удалось выйти')

    await assertWrappedHeader(boardScene, `открытая доска при ${width}px после ошибки выхода:`)
  })
})

describe('одна строка шапки при 650px (вне media query 630px): «Снег» и «Выйти» в ряд', () => {
  /** Центровка заголовка, правый край кнопок и та же строка для «Снега» и «Выйти». */
  async function assertOneRowHeader(scene: HTMLElement, prefix: string): Promise<void> {
    const sceneRect = scene.getBoundingClientRect()
    const titleRect = (await waitFor('.screen-title')).getBoundingClientRect()
    const snowRect = (await waitFor('.snow-toggle')).getBoundingClientRect()
    const logoutRect = (await waitFor('.logout-button')).getBoundingClientRect()

    const titleCenter = (titleRect.left + titleRect.right) / 2
    const sceneCenter = (sceneRect.left + sceneRect.right) / 2
    expect(
      Math.abs(titleCenter - sceneCenter),
      `${prefix} «Brello» должен стоять по центру окна: центр заголовка ${titleCenter.toFixed(1)}, центр сцены ${sceneCenter.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    const padding = parseFloat(getComputedStyle(scene).paddingRight)
    const sceneRightEdge = sceneRect.right - padding
    // В одну строку у правого края стоит только «Выйти»; «Снег» стоит левее него.
    expect(
      Math.abs(logoutRect.right - sceneRightEdge),
      `${prefix} «Выйти» должен стоять у правого края сцены: край ${logoutRect.right.toFixed(1)}, край сцены ${sceneRightEdge.toFixed(1)}`,
    ).toBeLessThanOrEqual(8)

    // Одна строка: вертикальные центры кнопок совпадают (кнопки разной высоты
    // и выровнены по центру строки, поэтому верха не равны), «Снег» левее «Выйти».
    const snowCenter = (snowRect.top + snowRect.bottom) / 2
    const logoutCenter = (logoutRect.top + logoutRect.bottom) / 2
    expect(
      Math.abs(snowCenter - logoutCenter),
      `${prefix} «Снег» и «Выйти» должны быть в одной строке: центр «Снега» ${snowCenter.toFixed(1)}, центр «Выйти» ${logoutCenter.toFixed(1)}`,
    ).toBeLessThanOrEqual(2)
    expect(
      snowRect.right <= logoutRect.left,
      `${prefix} «Снег» должен стоять левее «Выйти»: right «Снега» ${snowRect.right.toFixed(1)}, left «Выйти» ${logoutRect.left.toFixed(1)}`,
    ).toBe(true)

    // Кнопки в одной строке с заголовком не должны его пересекать.
    expect(
      titleRect.right <= snowRect.left,
      `${prefix} «Brello» должен быть левее кнопок: right заголовка ${titleRect.right.toFixed(1)}, left «Снега» ${snowRect.left.toFixed(1)}`,
    ).toBe(true)
  }

  test('список досок при 650x700: «Снег» и «Выйти» в один ряд справа от «Brello»', async () => {
    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(650, 700)
    mountApp()
    const scene = await waitFor('.scene.scene-app')
    await assertOneRowHeader(scene, 'список досок при 650px:')
  })

  test('открытая доска при 650x700: та же однострочная шапка', async () => {

    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/boards/b-1') return wideBoard(3) as never
      if (path === '/api/labels') return emptyLabels as never
      if (path === '/api/me') return { id: 'a-1', login: 'alfa', displayName: 'Альфа' } as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(650, 700)
    mountApp()
    await waitFor('.scene.scene-app')
    const plate = await waitFor('.board-open')
    plate.click()
    const boardScene = await waitFor('.scene.scene-board')
    await waitFor('.columns-row')
    await assertOneRowHeader(boardScene, 'открытая доска при 650px:')
  })
})

describe('T004 / User Story 2: открытие панели помощника не сдвигает кнопки шапки', () => {
  type HeaderSnapshot = Record<'assistant' | 'snow' | 'logout', { top: number; right: number; left: number }>

  async function snapshotHeader(): Promise<HeaderSnapshot> {
    const assistant = (await waitFor('.assistant-toggle')).getBoundingClientRect()
    const snow = (await waitFor('.snow-toggle')).getBoundingClientRect()
    const logout = (await waitFor('.logout-button')).getBoundingClientRect()
    return {
      assistant: { top: assistant.top, right: assistant.right, left: assistant.left },
      snow: { top: snow.top, right: snow.right, left: snow.left },
      logout: { top: logout.top, right: logout.right, left: logout.left },
    }
  }

  function assertUnchanged(before: HeaderSnapshot, after: HeaderSnapshot, prefix: string): void {
    for (const [name, key] of [
      ['«BRELLO AI»', 'assistant'],
      ['«Снег»', 'snow'],
      ['«Выйти»', 'logout'],
    ] as const) {
      for (const edge of ['top', 'right', 'left'] as const) {
        const delta = after[key][edge] - before[key][edge]
        expect(
          Math.abs(delta),
          `${prefix} кнопка ${name} не должна смещаться по ${edge}: было ${before[key][edge].toFixed(1)}, стало ${after[key][edge].toFixed(1)}, сдвиг ${delta.toFixed(1)}px`,
        ).toBeLessThanOrEqual(1)
      }
    }
  }

  test('список досок, 900x700: открытие и закрытие панели оставляют три кнопки шапки на месте', async () => {
    sessionOk = true
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/assistant/dialogs?archived=false') return [] as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')

    const before = await snapshotHeader()

    const toggle = await waitFor('.assistant-toggle')
    toggle.click()
    await waitFor('.assistant-panel')

    const opened = await snapshotHeader()
    assertUnchanged(before, opened, 'панель открыта:')

    const openedToggle = await waitFor('.assistant-toggle')
    openedToggle.click()
    await waitFor('.assistant-toggle[aria-pressed="false"]')
    expect(
      document.querySelector('.assistant-panel'),
      'повторный клик должен закрыть панель',
    ).toBeNull()

    const closed = await snapshotHeader()
    assertUnchanged(before, closed, 'панель закрыта снова:')
  })
})

describe('User Story 3 / FR-007..FR-009: пульс «BRELLO AI» при закрытой панели', () => {
  function mockSession(): void {
    mockedGet.mockImplementation(async (path: string) => {
      if (path === '/api/boards') return [summary('b-1', 'Доска')] as never
      if (path === '/api/assistant/dialogs?archived=false') return [] as never
      throw new Error(`неожиданный apiGet: ${path}`)
    })
  }

  function assertPulsing(toggle: HTMLElement, prefix: string): void {
    const style = getComputedStyle(toggle)
    expect(
      style.animationName,
      `${prefix} у кнопки «BRELLO AI» должна быть анимация пульса (animationName не none), получено «${style.animationName}»`,
    ).not.toBe('none')
    expect(
      style.animationDuration,
      `${prefix} анимация пульса должна иметь ненулевую длительность (animationDuration не 0s), получено «${style.animationDuration}»`,
    ).not.toBe('0s')
  }

  function assertNotPulsing(toggle: HTMLElement, prefix: string): void {
    const style = getComputedStyle(toggle)
    const still =
      style.animationName === 'none' ||
      style.animationDuration === '0s' ||
      style.animationIterationCount === '0'
    expect(
      still,
      `${prefix} пульса быть не должно: animationName=«${style.animationName}», animationDuration=«${style.animationDuration}», iterationCount=«${style.animationIterationCount}»`,
    ).toBe(true)
  }

  test('список досок, 900x700: закрытая панель пульсирует, открытая — нет, reduced-motion — нет, размер кнопки не меняется', async () => {
    sessionOk = true
    mockSession()

    await page.viewport(900, 700)
    mountApp()
    await waitFor('.top-bar')

    // 1. Закрытая панель: пульс есть.
    const closedToggle = await waitFor('.assistant-toggle')
    assertPulsing(closedToggle, 'панель закрыта:')
    const closedRect = closedToggle.getBoundingClientRect()

    // 2. Открываем панель: пульс прекращается (FR-008).
    closedToggle.click()
    await waitFor('.assistant-panel')
    const openedToggle = await waitFor('.assistant-toggle')
    assertNotPulsing(openedToggle, 'панель открыта:')

    // FR-009: пульс не меняет занимаемое кнопкой место (закрыто-с-пульсом vs открыто).
    const openedRect = openedToggle.getBoundingClientRect()
    expect(
      Math.abs(openedRect.width - closedRect.width),
      `ширина кнопки «BRELLO AI» не должна меняться от пульса: закрыто ${closedRect.width.toFixed(1)}px, открыто ${openedRect.width.toFixed(1)}px`,
    ).toBeLessThanOrEqual(1)
    expect(
      Math.abs(openedRect.height - closedRect.height),
      `высота кнопки «BRELLO AI» не должна меняться от пульса: закрыто ${closedRect.height.toFixed(1)}px, открыто ${openedRect.height.toFixed(1)}px`,
    ).toBeLessThanOrEqual(1)

    // 3. Reduced motion: пульса нет даже с закрытой панелью (FR-008).
    //    Стаб подменяет window.matchMedia ДО монтирования свежего App.
    const originalMatchMedia = window.matchMedia
    const reducedQuery = (query: string): MediaQueryList => {
      const mql = originalMatchMedia.call(window, query)
      if (query.includes('prefers-reduced-motion')) {
        Object.defineProperty(mql, 'matches', { value: true, configurable: true })
      }
      return mql
    }
    window.matchMedia = reducedQuery as typeof window.matchMedia
    try {
      // Демонтируем предыдущее монтирование (afterEach сюда не заглядывает до конца теста).
      root?.unmount()
      container?.remove()
      root = null
      container = null

      mountApp()
      await waitFor('.top-bar')
      const reducedToggle = await waitFor('.assistant-toggle')
      assertNotPulsing(reducedToggle, 'reduced-motion, панель закрыта:')
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})

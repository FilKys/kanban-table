// Автоскролл dnd-kit разрешаем только там, где он безопасен:
// вертикально — окно (скроллящий элемент документа), по горизонтали — только
// ряд колонок. Сцена и прочие элементы не скроллятся, чтобы страница не уехала.
export function canScroll(element: Element): boolean {
  if (typeof document !== 'undefined' && element === document.scrollingElement) {
    return true
  }
  return element.className === 'columns-row'
}

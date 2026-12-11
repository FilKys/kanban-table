import { expect, test } from 'vitest'

test('browser mode sanity: runs in real Chromium', () => {
  expect(typeof document.title).toBe('string')
  expect(1 + 1).toBe(2)
})

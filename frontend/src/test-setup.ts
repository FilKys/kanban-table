import { expect } from 'vitest'

// Тесты пользуются матчерами toBeDisabled/toBeEnabled. Тянуть @testing-library/jest-dom
// ради двух матчеров не стали — описываем их сами: у кнопки должен быть атрибут disabled.
expect.extend({
  toBeDisabled(received: unknown) {
    const element = received as HTMLElement | null
    const disabled = element !== null && 'disabled' in element && element.disabled === true
    return {
      pass: disabled,
      message: () => `ожидается, что элемент ${disabled ? 'выключен' : 'включён'} (атрибут disabled)`,
    }
  },
  toBeEnabled(received: unknown) {
    const element = received as HTMLElement | null
    const enabled = element === null || !('disabled' in element) || element.disabled !== true
    return {
      pass: enabled,
      message: () => `ожидается, что элемент ${enabled ? 'включён' : 'выключен'} (атрибут disabled)`,
    }
  },
})

import { render, screen } from '@testing-library/react'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import i18n from '@renderer/i18n/resolver'

import { ToolBlockGroupHeaderContent } from '../ToolBlockGroup'

// The real catalog and the real header: «N вызовов инструментов» above an Agent's finished work.
describe('tool call count in the work summary', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('ru-RU')
  })
  afterAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  it.each([
    [1, '1 вызов инструментов'],
    [2, '2 вызова инструментов'],
    [4, '4 вызова инструментов'],
    [5, '5 вызовов инструментов'],
    [11, '11 вызовов инструментов'],
    [14, '14 вызовов инструментов'],
    [21, '21 вызов инструментов'],
    [22, '22 вызова инструментов'],
    [25, '25 вызовов инструментов']
  ])('agrees with %i', (count, label) => {
    render(<ToolBlockGroupHeaderContent items={[]} count={count} preferSummary />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })
})

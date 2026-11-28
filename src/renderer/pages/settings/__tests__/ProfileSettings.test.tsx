import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ProfileSettings } from '../ProfileSettings'

vi.mock('@renderer/components/UserProfileEditor', () => ({
  UserProfileEditor: () => <button type="button" aria-label="Avatar editor" />
}))
vi.mock('../SubscriptionSettings', () => ({
  SubscriptionSettings: () => <div>Subscription and quota</div>
}))
vi.mock('@renderer/enterprise/dialogist/DialogistProfilePanel', () => ({
  DialogistProfilePanel: () => <div>Dialogist ID Profile</div>
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('ProfileSettings', () => {
  afterEach(() => {
    delete (globalThis as { __APP_BRAND__?: unknown }).__APP_BRAND__
  })

  it('renders DialogistProfilePanel when dialogistAuth brand feature is enabled (Era)', () => {
    render(<ProfileSettings />)

    expect(screen.getByText('Dialogist ID Profile')).toBeInTheDocument()
    expect(screen.queryByText('Subscription and quota')).not.toBeInTheDocument()
  })

  it('shows Cherry profile editing and subscription usage under Cherry brand', () => {
    vi.stubGlobal('__APP_BRAND__', 'cherry')
    render(<ProfileSettings />)

    expect(screen.getByRole('button', { name: 'Avatar editor' })).toBeInTheDocument()
    expect(screen.getByText('Subscription and quota')).toBeInTheDocument()
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { BrandLoadingSpinner } from '../BrandLoadingSpinner'

describe('BrandLoadingSpinner', () => {
  it('renders a frameless transparent video spinner with 3x playback rate', () => {
    render(<BrandLoadingSpinner size={26} />)

    const wrapper = screen.getByTestId('era-video-spinner')
    expect(wrapper).toHaveAttribute('data-playback-rate', '3')
    expect(wrapper).toHaveStyle({ width: '26px', height: '26px' })
    expect(wrapper.className).toContain('bg-transparent')
    expect(wrapper.className).not.toContain('rounded-full')
    expect(wrapper.className).not.toContain('ring-')

    const video = wrapper.querySelector('video')
    expect(video).not.toBeNull()
    expect(video?.muted).toBe(true)
    expect(video?.loop).toBe(true)

    if (video) {
      fireEvent.loadedMetadata(video)
      expect(video.defaultPlaybackRate).toBe(3)
      expect(video.playbackRate).toBe(3)
    }
  })
})

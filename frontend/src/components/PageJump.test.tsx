import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PageJump from './PageJump'

function renderJump(page = 0, totalPages = 99) {
  const onJump = vi.fn()
  render(<PageJump page={page} totalPages={totalPages} onJump={onJump} />)
  return { onJump, input: screen.getByRole('textbox', { name: 'Go to page' }) as HTMLInputElement }
}

describe('page jump', () => {
  afterEach(cleanup)

  it('shows the current page and total and jumps to a typed page on Enter', async () => {
    const user = userEvent.setup()
    const { onJump, input } = renderJump(0, 99)

    expect(input).toHaveValue('1')
    expect(screen.getByText('of 99')).toBeInTheDocument()

    await user.clear(input)
    await user.type(input, '42{Enter}')

    expect(onJump).toHaveBeenCalledExactlyOnceWith(41)
  })

  it('jumps with the Go button', async () => {
    const user = userEvent.setup()
    const { onJump, input } = renderJump(4, 10)

    await user.clear(input)
    await user.type(input, '7')
    await user.click(screen.getByRole('button', { name: 'Go' }))

    expect(onJump).toHaveBeenCalledExactlyOnceWith(6)
  })

  it('clamps out-of-range pages to the first and last page', async () => {
    const user = userEvent.setup()
    const { onJump, input } = renderJump(4, 10)

    await user.clear(input)
    await user.type(input, '500{Enter}')
    expect(onJump).toHaveBeenLastCalledWith(9)
    expect(input).toHaveValue('10')

    await user.clear(input)
    await user.type(input, '0{Enter}')
    expect(onJump).toHaveBeenLastCalledWith(0)
    expect(input).toHaveValue('1')
  })

  it('ignores empty input and the current page, and strips non-digits', async () => {
    const user = userEvent.setup()
    const { onJump, input } = renderJump(2, 10)

    await user.clear(input)
    await user.type(input, '{Enter}')
    expect(onJump).not.toHaveBeenCalled()
    expect(input).toHaveValue('3')

    await user.clear(input)
    await user.type(input, 'a-3b{Enter}')
    expect(onJump).not.toHaveBeenCalled()
    expect(input).toHaveValue('3')
  })

  it('announces the current page for assistive technology', () => {
    renderJump(1, 5)

    expect(screen.getByRole('status')).toHaveTextContent('Page 2 of 5')
  })
})

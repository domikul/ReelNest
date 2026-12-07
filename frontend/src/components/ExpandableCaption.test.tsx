import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import ExpandableCaption from './ExpandableCaption'

describe('expandable captions', () => {
  afterEach(cleanup)

  it('shows a short caption in full without a toggle', () => {
    render(<ExpandableCaption caption="A short synthetic caption." />)

    expect(screen.getByText('A short synthetic caption.')).not.toHaveClass(
      'library-post-caption--collapsed',
    )
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('collapses a long caption and expands and collapses it on demand', async () => {
    const user = userEvent.setup()
    const longCaption = 'Synthetic caption sentence. '.repeat(15).trim()
    render(<ExpandableCaption caption={longCaption} />)

    const caption = screen.getByText(longCaption)
    const toggle = screen.getByRole('button', { name: 'Show more' })
    expect(caption).toHaveClass('library-post-caption--collapsed')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(toggle)

    expect(caption).not.toHaveClass('library-post-caption--collapsed')
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )

    await user.click(screen.getByRole('button', { name: 'Show less' }))

    expect(caption).toHaveClass('library-post-caption--collapsed')
  })

  it('collapses a caption with many short lines', () => {
    render(<ExpandableCaption caption={'one\ntwo\nthree\nfour'} />)

    expect(screen.getByRole('button', { name: 'Show more' })).toBeInTheDocument()
  })
})

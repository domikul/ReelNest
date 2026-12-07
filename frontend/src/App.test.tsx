import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const fetchMock = vi.fn<typeof fetch>()
let rejectCleanup = false
let libraryTotal = 0
let latestImport: Record<string, unknown> | null = null

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function renderApp() {
  const view = render(<App />)
  await waitFor(() => expect(document.getElementById('import')?.closest('section')).toBeVisible())
  return view
}

function importCard(): HTMLElement {
  const card = document.getElementById('import')
  if (!card) {
    throw new Error('Import card was not rendered.')
  }
  return card
}

function cleanupCalls() {
  return fetchMock.mock.calls.filter(
    ([input, init]) => String(input) === '/api/library' && init?.method === 'DELETE',
  )
}

describe('ReelNest application shell', () => {
  beforeEach(() => {
    window.localStorage.clear()
    delete document.documentElement.dataset.theme
    rejectCleanup = false
    libraryTotal = 0
    latestImport = null
    Element.prototype.scrollIntoView = vi.fn()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (input, init) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        const size = Number(new URL(path, 'http://localhost').searchParams.get('size') ?? 20)
        return jsonResponse({
          items: [],
          page: 0,
          size,
          totalElements: libraryTotal,
          totalPages: libraryTotal > 0 ? 1 : 0,
          hasNext: false,
          hasPrevious: false,
        })
      }
      if (path === '/api/library' && init?.method === 'DELETE') {
        if (rejectCleanup) {
          return jsonResponse({}, 500)
        }
        libraryTotal = 0
        latestImport = null
        return new Response(null, { status: 204 })
      }
      if (path === '/api/imports/latest') {
        return latestImport ? jsonResponse(latestImport) : new Response(null, { status: 204 })
      }
      if (path === '/api/imports') {
        libraryTotal = 1
        latestImport = {
          importId: 'synthetic-import-id',
          status: 'COMPLETED',
          addedCount: 1,
          updatedCount: 0,
          skippedCount: 0,
          errorCount: 0,
          errors: [],
          createdAt: '2026-10-25T12:00:00Z',
        }
        return jsonResponse(latestImport, 201)
      }
      return jsonResponse({}, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    cleanup()
  })

  it('renders the welcome heading and the import flow without any sign-in', async () => {
    await renderApp()

    expect(
      screen.getByRole('heading', { name: 'Your saved reels. Finally at home.' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/Instagram saved_posts export/)).toBeVisible()
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sign (in|out)/i })).not.toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toHaveTextContent(
      'Import',
    )
  })

  it('hides the import card when posts already exist and reveals it on demand', async () => {
    libraryTotal = 2
    const user = userEvent.setup()
    render(<App />)

    const manageButton = await screen.findByRole('button', { name: 'Manage data' })
    expect(importCard()).not.toBeVisible()
    expect(
      screen.queryByRole('heading', { name: 'Your saved reels. Finally at home.' }),
    ).not.toBeInTheDocument()
    expect(manageButton).toHaveAttribute('aria-expanded', 'false')

    await user.click(manageButton)

    expect(importCard()).toBeVisible()
    expect(manageButton).toHaveAttribute('aria-expanded', 'true')
    expect(
      screen.getByRole('heading', { name: 'Update your saved posts' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clean up data' })).toBeVisible()

    await user.click(within(importCard()).getByRole('button', { name: 'Close' }))

    expect(importCard()).not.toBeVisible()
  })

  it('shows the import card again after all data is cleaned up', async () => {
    libraryTotal = 2
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Manage data' }))
    await user.click(screen.getByRole('button', { name: 'Clean up data' }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete everything' }))

    expect(
      await screen.findByRole('heading', { name: 'Your saved reels. Finally at home.' }),
    ).toBeInTheDocument()
    expect(importCard()).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Manage data' })).not.toBeInTheDocument()
  })

  it.each(['light', 'dark', 'system'] as const)(
    'applies and persists the %s theme',
    (theme) => {
      render(<App />)

      fireEvent.change(screen.getByRole('combobox', { name: 'Color theme' }), {
        target: { value: theme },
      })

      expect(document.documentElement).toHaveAttribute('data-theme', theme)
      expect(window.localStorage.getItem('reelnest-theme')).toBe(theme)
    },
  )

  it('restores a saved theme on startup', () => {
    window.localStorage.setItem('reelnest-theme', 'dark')

    render(<App />)

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })

  it('imports a file without requiring a session or security token', async () => {
    const user = userEvent.setup()
    await renderApp()

    await user.upload(
      screen.getByLabelText(/Instagram saved_posts export/),
      new File(['<html></html>'], 'saved_posts.html', { type: 'text/html' }),
    )
    await user.click(within(importCard()).getByRole('button', { name: 'Import saved posts' }))

    expect(await screen.findByText('Your saved posts are ready')).toBeInTheDocument()
    const importCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/imports')
    expect(importCall?.[1]).toEqual(expect.objectContaining({ method: 'POST' }))
    expect(importCall?.[1]?.headers).toBeUndefined()
  })

  it('shows when the last file was uploaded in the data panel and updates it after an import', async () => {
    libraryTotal = 2
    latestImport = {
      importId: 'earlier-import-id',
      status: 'COMPLETED_WITH_ERRORS',
      addedCount: 5,
      updatedCount: 2,
      skippedCount: 0,
      errorCount: 1,
      errors: [],
      createdAt: '2026-10-20T12:00:00Z',
    }
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Manage data' }))
    const info = await screen.findByText(/Last upload:/)
    expect(info).toHaveTextContent('5 added, 2 updated, 1 with errors')
    expect(within(info).getByText((_, element) => element?.tagName === 'TIME'))
      .toHaveAttribute('datetime', '2026-10-20T12:00:00Z')

    await user.upload(
      screen.getByLabelText(/Instagram saved_posts export/),
      new File(['<html></html>'], 'saved_posts.html', { type: 'text/html' }),
    )
    await user.click(within(importCard()).getByRole('button', { name: 'Import saved posts' }))

    await waitFor(() =>
      expect(screen.getByText(/Last upload:/)).toHaveTextContent('1 added, 0 updated'),
    )
  })

  it('shows no last-upload line before anything was imported and removes it after cleanup', async () => {
    const user = userEvent.setup()
    await renderApp()
    expect(screen.queryByText(/Last upload:/)).not.toBeInTheDocument()

    await user.upload(
      screen.getByLabelText(/Instagram saved_posts export/),
      new File(['<html></html>'], 'saved_posts.html', { type: 'text/html' }),
    )
    await user.click(within(importCard()).getByRole('button', { name: 'Import saved posts' }))
    expect(await screen.findByText(/Last upload:/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clean up data' }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete everything' }))

    await waitFor(() => expect(screen.queryByText(/Last upload:/)).not.toBeInTheDocument())
  })

  it('does not clean up data when the confirmation is cancelled', async () => {
    const user = userEvent.setup()
    await renderApp()

    await user.click(screen.getByRole('button', { name: 'Clean up data' }))
    expect(screen.getByRole('alertdialog', { name: 'Clean up all data?' })).toBeInTheDocument()
    expect(cleanupCalls()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(cleanupCalls()).toHaveLength(0)
  })

  it('cleans up all data only after the user confirms and resets the import form', async () => {
    const user = userEvent.setup()
    await renderApp()

    await user.upload(
      screen.getByLabelText(/Instagram saved_posts export/),
      new File(['<html></html>'], 'saved_posts.html', { type: 'text/html' }),
    )
    await user.click(within(importCard()).getByRole('button', { name: 'Import saved posts' }))
    expect(await screen.findByText('Your saved posts are ready')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clean up data' }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete everything' }))

    expect(await screen.findByText(/All data was removed/)).toBeInTheDocument()
    expect(cleanupCalls()).toHaveLength(1)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Your saved posts are ready')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Instagram saved_posts export/)).toBeInTheDocument()
  })

  it('keeps the confirmation open and shows a safe error when cleanup fails', async () => {
    rejectCleanup = true
    const user = userEvent.setup()
    await renderApp()

    await user.click(screen.getByRole('button', { name: 'Clean up data' }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete everything' }))

    expect(
      await within(screen.getByRole('alertdialog')).findByRole('alert'),
    ).toHaveTextContent('Your data could not be cleaned up. Please try again.')
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })
})

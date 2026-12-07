import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryPost } from '../api/library'
import LibraryView from './LibraryView'

const fetchMock = vi.fn<typeof fetch>()

const firstPost: LibraryPost = {
  id: '00000000-0000-0000-0000-000000000001',
  originalUrl: 'https://www.instagram.com/p/synthetic-post-1/',
  savedAt: '2026-01-03T00:00:00Z',
  favorite: false,
  creatorUsername: null,
  caption: null,
}

const secondPost: LibraryPost = {
  id: '00000000-0000-0000-0000-000000000002',
  originalUrl: 'https://www.instagram.com/p/synthetic-post-2/',
  savedAt: '2026-01-02T00:00:00Z',
  favorite: false,
  creatorUsername: null,
  caption: null,
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function noContentResponse(): Response {
  return new Response(null, { status: 204 })
}

function libraryPage(
  items: typeof firstPost[],
  page = 0,
  totalElements = items.length,
  totalPages = totalElements === 0 ? 0 : 1,
) {
  return {
    items,
    page,
    size: 20,
    totalElements,
    totalPages,
    hasNext: page + 1 < totalPages,
    hasPrevious: page > 0,
  }
}

function renderLibrary(onOpenImport = vi.fn(), onLibraryChanged = vi.fn()) {
  render(<LibraryView onOpenImport={onOpenImport} onLibraryChanged={onLibraryChanged} />)
  return { onOpenImport, onLibraryChanged }
}

describe('protected paginated library', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows a lazy Instagram preview and Reel label on library cards', async () => {
    const reelPost = {
      ...firstPost,
      originalUrl: 'https://www.instagram.com/reel/synthetic-code/',
    }
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([reelPost]))
      }
      return jsonResponse([])
    })
    renderLibrary()

    const preview = await screen.findByTitle('Instagram Reel preview')
    expect(preview).toHaveAttribute(
      'src',
      'https://www.instagram.com/reel/synthetic-code/embed/captioned/',
    )
    expect(preview).toHaveAttribute('loading', 'lazy')
    expect(screen.queryByRole('heading', { name: 'Instagram Reel' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Instagram may show the creator and caption/))
      .not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Open original on Instagram/ }))
      .not.toBeInTheDocument()
  })

  it('requests the next page from the server', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return path.includes('page=1')
          ? jsonResponse(libraryPage([secondPost], 1, 2, 2))
          : jsonResponse(libraryPage([firstPost], 0, 2, 2))
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    expect(await screen.findByRole('button', { name: 'View post details' })).toBeInTheDocument()
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View post details' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.map(([url]) => String(url)).filter((path) => path.startsWith('/api/posts?'))).toEqual([
      '/api/posts?page=0&size=20',
      '/api/posts?page=1&size=20',
    ])
  })

  it('searches and filters on the server using the current query and filter values', async () => {
    const categoryId = '00000000-0000-0000-0000-000000000010'
    const collectionId = '00000000-0000-0000-0000-000000000020'
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([secondPost]))
      }
      if (path === '/api/categories') {
        return jsonResponse([{
          id: categoryId,
          name: 'Synthetic category',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        }])
      }
      if (path === '/api/collections') {
        return jsonResponse([{
          id: collectionId,
          name: 'Synthetic collection',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          postCount: 1,
        }])
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    await screen.findByRole('button', { name: 'View post details' })
    await user.type(screen.getByRole('searchbox', { name: 'Search saved posts' }), 'wildflower')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await user.click(screen.getByText('Filters'))
    await user.click(screen.getByRole('checkbox', { name: 'Favorites only' }))
    await user.click(screen.getByRole('checkbox', { name: 'With personal note' }))
    await user.click(screen.getByRole('checkbox', { name: 'Synthetic category' }))
    await user.click(screen.getByRole('checkbox', { name: 'Synthetic collection' }))

    const postRequests = fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((path) => path.startsWith('/api/posts?'))
    const params = new URL(
      `http://localhost${postRequests[postRequests.length - 1] ?? ''}`,
    ).searchParams
    expect(params.get('q')).toBe('wildflower')
    expect(params.get('favorite')).toBe('true')
    expect(params.get('hasNote')).toBe('true')
    expect(params.getAll('categoryIds')).toEqual([categoryId])
    expect(params.getAll('collectionIds')).toEqual([collectionId])
    expect(params.get('page')).toBe('0')
    expect(await screen.findByRole('button', { name: 'Clear search and filters' }))
      .toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }))
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Favorites only' })).not.toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'With personal note' })).not.toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'Synthetic category' })).not.toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'Synthetic collection' })).not.toBeChecked()
    })
  })

  it('filters by with personal note and clears the merged filter panel', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).startsWith('/api/posts?')
        ? jsonResponse(libraryPage([firstPost]))
        : jsonResponse([]),
    )
    const user = userEvent.setup()
    renderLibrary()

    await screen.findByRole('button', { name: 'View post details' })
    await user.click(screen.getByText('Filters'))
    await user.click(screen.getByRole('checkbox', { name: 'With personal note' }))

    await waitFor(() => {
      const postRequests = fetchMock.mock.calls
        .map(([url]) => String(url))
        .filter((path) => path.startsWith('/api/posts?'))
      const params = new URL(
        `http://localhost${postRequests[postRequests.length - 1] ?? ''}`,
      ).searchParams
      expect(params.get('hasNote')).toBe('true')
      expect(params.get('page')).toBe('0')
    })

    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }))
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'With personal note' })).not.toBeChecked(),
    )
  })

  it('preserves the active search when requesting another server page', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        const params = new URL(`http://localhost${path}`).searchParams
        return params.get('page') === '1'
          ? jsonResponse(libraryPage([secondPost], 1, 21, 2))
          : jsonResponse(libraryPage([firstPost], 0, 21, 2))
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    await screen.findByRole('button', { name: 'View post details' })
    await user.type(screen.getByRole('searchbox', { name: 'Search saved posts' }), 'shoreline')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await user.click(await screen.findByRole('button', { name: 'Next' }))

    expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument()
    const postRequests = fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((path) => path.startsWith('/api/posts?'))
    const params = new URL(
      `http://localhost${postRequests[postRequests.length - 1] ?? ''}`,
    ).searchParams
    expect(params.get('q')).toBe('shoreline')
    expect(params.get('page')).toBe('1')
  })

  it('filters by saved month using the browser time zone and resets to the first page', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts/months')) {
        return jsonResponse([
          { month: '2026-02', count: 3 },
          { month: '2026-01', count: 5 },
        ])
      }
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([secondPost]))
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    await screen.findByRole('button', { name: 'View post details' })
    const monthSelect = screen.getByLabelText('Saved month')
    await waitFor(() => expect(within(monthSelect).getAllByRole('option')).toHaveLength(3))
    const options = within(monthSelect).getAllByRole('option') as HTMLOptionElement[]
    expect(options.map((option) => option.value)).toEqual(['', '2026-02', '2026-01'])
    expect(options[1]).toHaveTextContent('(3)')
    expect(options[2]).toHaveTextContent('(5)')
    expect(options[1]).toHaveTextContent('2026')

    await user.selectOptions(monthSelect, '2026-02')

    const postRequests = fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((path) => path.startsWith('/api/posts?'))
    const params = new URL(
      `http://localhost${postRequests[postRequests.length - 1] ?? ''}`,
    ).searchParams
    expect(params.get('month')).toBe('2026-02')
    expect(params.get('timeZone')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(params.get('page')).toBe('0')

    await user.click(await screen.findByRole('button', { name: 'Clear search and filters' }))
    await waitFor(() => expect(monthSelect).toHaveValue(''))
  })

  it('shows posts in a seeded random order that is kept across pages and can be reshuffled', async () => {
    const randomSpy = vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.1)
      .mockReturnValueOnce(0.2)
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        const params = new URL(`http://localhost${path}`).searchParams
        return params.get('page') === '1'
          ? jsonResponse(libraryPage([secondPost], 1, 21, 2))
          : jsonResponse(libraryPage([firstPost], 0, 21, 2))
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    await screen.findByRole('button', { name: 'View post details' })
    const toggle = screen.getByRole('switch', { name: 'Random order' })
    expect(toggle).not.toBeChecked()

    await user.click(toggle)
    expect(toggle).toBeChecked()
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    await screen.findByText('Page 2 of 2')

    const requests = () => fetchMock.mock.calls
      .map(([url]) => new URL(`http://localhost${String(url)}`))
      .filter((url) => url.pathname === '/api/posts')
    const firstRandomRequests = requests().filter((url) => url.searchParams.get('order') === 'random')
    expect(firstRandomRequests.map((url) => url.searchParams.get('page'))).toEqual(['0', '1'])
    expect(new Set(firstRandomRequests.map((url) => url.searchParams.get('seed'))).size).toBe(1)
    const firstSeed = firstRandomRequests[0].searchParams.get('seed')

    await user.click(toggle)
    expect(toggle).not.toBeChecked()
    await waitFor(() => {
      const latest = requests().at(-1)
      expect(latest?.searchParams.get('page')).toBe('0')
      expect(latest?.searchParams.has('order')).toBe(false)
      expect(latest?.searchParams.has('seed')).toBe(false)
    })

    await user.click(toggle)
    await waitFor(() => {
      const latest = requests().at(-1)
      expect(latest?.searchParams.get('page')).toBe('0')
      expect(latest?.searchParams.get('order')).toBe('random')
      expect(latest?.searchParams.get('seed')).not.toBe(firstSeed)
    })
    randomSpy.mockRestore()
  })

  it('jumps to a typed page while keeping the active search', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        const params = new URL(`http://localhost${path}`).searchParams
        const page = Number(params.get('page'))
        return jsonResponse(libraryPage([page === 0 ? firstPost : secondPost], page, 99 * 20, 99))
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    await screen.findByRole('button', { name: 'View post details' })
    await user.type(screen.getByRole('searchbox', { name: 'Search saved posts' }), 'shoreline')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    const pageInput = await screen.findByRole('textbox', { name: 'Go to page' })
    await user.clear(pageInput)
    await user.type(pageInput, '42{Enter}')

    expect(await screen.findByText('Page 42 of 99')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Go to page' })).toHaveValue('42')
    const postRequests = fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((path) => path.startsWith('/api/posts?'))
    const params = new URL(
      `http://localhost${postRequests[postRequests.length - 1] ?? ''}`,
    ).searchParams
    expect(params.get('page')).toBe('41')
    expect(params.get('q')).toBe('shoreline')
  })

  it('distinguishes an empty search from an empty library and clears it', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([]))
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.type(screen.getByRole('searchbox', { name: 'Search saved posts' }), 'missing')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(await screen.findByRole('heading', { name: 'No matching posts' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your library is empty' })).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Clear search and filters' })[0])
    expect(await screen.findByRole('heading', { name: 'Your library is empty' })).toBeInTheDocument()
  })

  it('shows a safe validation error without submitting a punctuation-only search', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).startsWith('/api/posts?')
        ? jsonResponse(libraryPage([]))
        : jsonResponse([]),
    )
    const user = userEvent.setup()
    renderLibrary()

    await user.type(screen.getByRole('searchbox', { name: 'Search saved posts' }), '!!!')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Search must include letters or numbers',
    )
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/posts?')))
      .toHaveLength(1)
  })

  it('shows post details, a safe original link, and unavailable-metadata fallbacks', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([firstPost]))
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories')) {
        return jsonResponse([])
      }
      if (path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(firstPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'View post details' }))

    expect(await screen.findByRole('heading', { name: 'Instagram post' })).toBeInTheDocument()
    expect(screen.getAllByText('Not available in this import')).toHaveLength(3)
    const originalLink = screen.getByRole('link', { name: /Open original Instagram post/ })
    expect(originalLink).toHaveAttribute('href', firstPost.originalUrl)
    expect(originalLink).toHaveAttribute('target', '_blank')
    expect(originalLink).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByLabelText('Post preview unavailable')).not.toBeInTheDocument()
    expect(screen.queryByText('Preview unavailable')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/posts/${firstPost.id}`,
      expect.objectContaining({ method: 'GET' }),
    )

    await user.click(screen.getByRole('button', { name: 'Open post viewer' }))
    expect(await screen.findByRole('heading', { name: 'Post type unavailable' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to post details' }))
    expect(await screen.findByRole('heading', { name: 'Instagram post' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([url, options]) =>
      String(url).endsWith('/view') && options?.method === 'PUT',
    )).toHaveLength(1)
  })

  it('does not delete a post when the confirmation is cancelled', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([firstPost]))
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories') || path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(firstPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'View post details' }))
    await user.click(await screen.findByRole('button', { name: 'Delete post' }))
    expect(screen.getByRole('alertdialog', { name: 'Delete this post?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Instagram post' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false)
  })

  it('deletes a confirmed post, returns to the library, and no longer lists it', async () => {
    let remaining = [firstPost, secondPost]
    fetchMock.mockImplementation(async (input, options) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage(remaining))
      }
      if (path === `/api/posts/${firstPost.id}` && options?.method === 'DELETE') {
        remaining = remaining.filter((post) => post.id !== firstPost.id)
        return noContentResponse()
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories') || path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(firstPost)
    })
    const user = userEvent.setup()
    const { onLibraryChanged } = renderLibrary()

    await user.click((await screen.findAllByRole('button', { name: 'View post details' }))[0])
    await user.click(await screen.findByRole('button', { name: 'Delete post' }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete post' }))

    expect(await screen.findByRole('heading', { name: 'Saved posts' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'View post details' })).toHaveLength(1),
    )
    expect(screen.queryByRole('heading', { name: 'Instagram post' })).not.toBeInTheDocument()
    expect(screen.getByText('1 post')).toBeInTheDocument()
    expect(onLibraryChanged).toHaveBeenCalledOnce()
  })

  it('goes back one page when the only post on the last page is deleted', async () => {
    let lastPagePosts = [secondPost]
    fetchMock.mockImplementation(async (input, options) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        const params = new URL(`http://localhost${path}`).searchParams
        return params.get('page') === '1'
          ? jsonResponse(libraryPage(lastPagePosts, 1, lastPagePosts.length ? 21 : 20, lastPagePosts.length ? 2 : 1))
          : jsonResponse(libraryPage([firstPost], 0, lastPagePosts.length ? 21 : 20, lastPagePosts.length ? 2 : 1))
      }
      if (path === `/api/posts/${secondPost.id}` && options?.method === 'DELETE') {
        lastPagePosts = []
        return noContentResponse()
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: secondPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories') || path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(secondPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'Next' }))
    await user.click(await screen.findByRole('button', { name: 'View post details' }))
    await user.click(await screen.findByRole('button', { name: 'Delete post' }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete post' }))

    await waitFor(() => {
      const posts = fetchMock.mock.calls
        .map(([url]) => new URL(`http://localhost${String(url)}`))
        .filter((url) => url.pathname === '/api/posts')
      expect(posts.at(-1)?.searchParams.get('page')).toBe('0')
    })
    expect(await screen.findByRole('button', { name: 'View post details' })).toBeInTheDocument()
    expect(screen.queryByText('No posts on this page')).not.toBeInTheDocument()
  })

  it('keeps the post and shows a safe error when deleting fails', async () => {
    fetchMock.mockImplementation(async (input, options) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([firstPost]))
      }
      if (options?.method === 'DELETE') {
        return jsonResponse({ detail: 'Sensitive delete failure.' }, 503)
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories') || path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(firstPost)
    })
    const user = userEvent.setup()
    const { onLibraryChanged } = renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'View post details' }))
    await user.click(await screen.findByRole('button', { name: 'Delete post' }))
    await user.click(screen.getByRole('button', { name: 'Yes, delete post' }))

    const dialog = await screen.findByRole('alertdialog')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The library service is unavailable. Please try again.',
    )
    expect(screen.queryByText('Sensitive delete failure.')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Instagram post' })).toBeInTheDocument()
    expect(onLibraryChanged).not.toHaveBeenCalled()
  })

  it('shows imported captions and creators in the library and post viewer', async () => {
    const captionedPost = {
      ...firstPost,
      creatorUsername: 'synthetic_creator',
      caption: 'Synthetic caption from saved_posts.html.',
    }
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([captionedPost]))
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories')) {
        return jsonResponse([])
      }
      if (path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(captionedPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    expect(await screen.findAllByText(captionedPost.caption)).not.toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'View post details' }))
    expect(await screen.findByText('synthetic_creator')).toBeInTheDocument()
    expect(screen.getAllByText(captionedPost.caption)).not.toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Open post viewer' }))
    expect(await screen.findByText(captionedPost.caption)).toBeInTheDocument()
  })

  it('navigates in the library page order and records each manually selected post as viewed', async () => {
    const posts = new Map([
      [firstPost.id, firstPost],
      [secondPost.id, secondPost],
    ])
    const viewedPostIds: string[] = []
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([firstPost, secondPost]))
      }
      if (path.endsWith('/view')) {
        viewedPostIds.push(path.split('/')[3])
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        const postId = path.split('/')[3]
        return jsonResponse({ postId, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories') || path.endsWith('/collections')) {
        return jsonResponse([])
      }
      const postId = path.split('/')[3]
      return jsonResponse(posts.get(postId) ?? firstPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click((await screen.findAllByRole('button', { name: 'View post details' }))[0])
    await waitFor(() => expect(viewedPostIds).toEqual([firstPost.id]))
    await user.click(screen.getByRole('button', { name: 'Open post viewer' }))
    expect(await screen.findByText(/Post\s+1\s+of\s+2/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next post' }))

    expect(await screen.findByText(/Post\s+2\s+of\s+2/)).toBeInTheDocument()
    await waitFor(() => expect(viewedPostIds).toEqual([firstPost.id, secondPost.id]))
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/posts/${secondPost.id}`,
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('sets and removes favorite state from a card and from post details', async () => {
    let favorite = false
    fetchMock.mockImplementation(async (input, options) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([{ ...firstPost, favorite }]))
      }
      if (path.endsWith('/favorite')) {
        favorite = JSON.parse(String(options?.body)).favorite
        return jsonResponse({ ...firstPost, favorite })
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories')) {
        return jsonResponse([])
      }
      if (path.endsWith('/collections')) {
        return jsonResponse([])
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      return jsonResponse({ ...firstPost, favorite })
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'Add to favorites' }))
    expect(await screen.findByRole('button', { name: 'Remove from favorites' }))
      .toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'View post details' }))
    expect(await screen.findByRole('heading', { name: 'Instagram post' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove from favorites' }))
    expect(await screen.findByRole('button', { name: 'Add to favorites' }))
      .toHaveAttribute('aria-pressed', 'false')

    await user.click(screen.getByRole('button', { name: 'Back to library' }))
    expect(await screen.findByRole('button', { name: 'Add to favorites' }))
      .toHaveAttribute('aria-pressed', 'false')

    const favoriteRequests = fetchMock.mock.calls.filter(
      ([url, options]) => String(url).endsWith('/favorite') && options?.method === 'PUT',
    )
    expect(favoriteRequests).toHaveLength(2)
    expect(favoriteRequests[0][1]).toEqual(expect.objectContaining({
      headers: {
        'Content-Type': 'application/json',
      },
      body: '{"favorite":true}',
    }))
    expect(favoriteRequests[1][1]).toEqual(expect.objectContaining({
      body: '{"favorite":false}',
    }))
  })

  it('keeps the previous favorite state and allows retry when saving fails', async () => {
    fetchMock.mockImplementation(async (_input, options) => {
      const path = String(_input)
      if (path.endsWith('/favorite') && options?.method === 'PUT') {
        return jsonResponse({ detail: 'Sensitive persistence failure.' }, 503)
      }
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([firstPost]))
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories')) {
        return jsonResponse([])
      }
      if (path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(firstPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'Add to favorites' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The library service is unavailable. Please try again.',
    )
    const favoriteButton = screen.getByRole('button', { name: 'Add to favorites' })
    expect(favoriteButton).toHaveAttribute('aria-pressed', 'false')
    expect(favoriteButton).toBeEnabled()
    expect(screen.queryByText('Sensitive persistence failure.')).not.toBeInTheDocument()
  })

  it('shows an empty-library state and offers the import flow', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).startsWith('/api/posts?')
        ? jsonResponse(libraryPage([]))
        : jsonResponse([]),
    )
    const user = userEvent.setup()
    const { onOpenImport } = renderLibrary()

    expect(await screen.findByRole('heading', { name: 'Your library is empty' }))
      .toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Recently watched' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Import saved posts' }))
    expect(onOpenImport).toHaveBeenCalledOnce()
  })

  it('records a view when details open', async () => {
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([firstPost]))
      }
      if (path.endsWith('/view')) {
        return noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories') || path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(firstPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'View post details' }))
    expect(await screen.findByRole('heading', { name: 'Instagram post' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/posts/${firstPost.id}/view`,
      expect.objectContaining({
        method: 'PUT',
      }),
    )

    await user.click(screen.getByRole('button', { name: 'Back to library' }))
    expect(await screen.findByRole('button', { name: 'View post details' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Recently watched' })).not.toBeInTheDocument()
  })

  it('shows a safe view-tracking error and retries the operation', async () => {
    let viewAttempts = 0
    fetchMock.mockImplementation(async (input) => {
      const path = String(input)
      if (path.startsWith('/api/posts?')) {
        return jsonResponse(libraryPage([firstPost]))
      }
      if (path.endsWith('/view')) {
        viewAttempts += 1
        return viewAttempts === 1
          ? jsonResponse({ detail: 'Sensitive view failure.' }, 503)
          : noContentResponse()
      }
      if (path.endsWith('/notes')) {
        return jsonResponse({ postId: firstPost.id, note: null, updatedAt: null })
      }
      if (path.endsWith('/categories') || path.endsWith('/collections')) {
        return jsonResponse([])
      }
      return jsonResponse(firstPost)
    })
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'View post details' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The library service is unavailable. Please try again.',
    )
    expect(screen.queryByText('Sensitive view failure.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry view tracking' }))

    await waitFor(() => expect(viewAttempts).toBe(2))
    expect(screen.queryByRole('button', { name: 'Retry view tracking' })).not.toBeInTheDocument()
  })

  it('opens the category manager from the library and returns to saved posts', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).startsWith('/api/posts?')
        ? jsonResponse(libraryPage([]))
        : jsonResponse([]),
    )
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'Manage categories' }))
    expect(await screen.findByRole('heading', { name: 'Manage categories' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to library' }))
    expect(await screen.findByRole('heading', { name: 'Saved posts' })).toBeInTheDocument()
  })

  it('opens the collection manager from the library and returns to saved posts', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).startsWith('/api/posts?')
        ? jsonResponse(libraryPage([]))
        : jsonResponse([]),
    )
    const user = userEvent.setup()
    renderLibrary()

    await user.click(await screen.findByRole('button', { name: 'Manage collections' }))
    expect(await screen.findByRole('heading', { name: 'Manage collections' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to library' }))
    expect(await screen.findByRole('heading', { name: 'Saved posts' })).toBeInTheDocument()
  })

  it('shows an out-of-range no-results state with a route back to page one', async () => {
    let pageRequest = 0
    const pages = [
      libraryPage([firstPost], 0, 21, 2),
      libraryPage([], 1, 21, 2),
      libraryPage([firstPost], 0, 21, 2),
    ]
    fetchMock.mockImplementation(async (input) => {
      if (String(input).startsWith('/api/posts?')) {
        return jsonResponse(pages[pageRequest++])
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    await screen.findByRole('heading', { name: 'No posts on this page' })

    await user.click(screen.getByRole('button', { name: 'Return to the first page' }))
    expect(await screen.findByRole('button', { name: 'View post details' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.map(([url]) => String(url)).filter((path) => path.startsWith('/api/posts?'))).toEqual([
      '/api/posts?page=0&size=20',
      '/api/posts?page=1&size=20',
      '/api/posts?page=0&size=20',
    ])
  })

  it('reports safe load errors and allows retrying', async () => {
    let firstPageRequest = true
    fetchMock.mockImplementation(async (input) => {
      if (String(input).startsWith('/api/posts?')) {
        if (firstPageRequest) {
          firstPageRequest = false
          throw new Error('Synthetic private response text.')
        }
        return jsonResponse(libraryPage([firstPost]))
      }
      return jsonResponse([])
    })
    const user = userEvent.setup()
    renderLibrary()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not connect to ReelNest. Check your connection and retry.',
    )
    expect(screen.queryByText('Synthetic private response text.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'View post details' })).toBeInTheDocument()
  })

  it('rejects an unsafe URL from an unexpected API response', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).startsWith('/api/posts?')
        ? jsonResponse(libraryPage([
            { ...firstPost, originalUrl: 'javascript:alert(1)' },
          ]))
        : jsonResponse([]),
    )
    renderLibrary()

    expect(await screen.findByText('The server returned an unexpected library response.')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The server returned an unexpected library response.',
    )
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

export interface LibraryPost {
  id: string
  originalUrl: string
  savedAt: string
  favorite: boolean
  creatorUsername: string | null
  caption: string | null
}

export interface LibraryPostNote {
  postId: string
  note: string | null
  updatedAt: string | null
}

export const MAX_NOTE_LENGTH = 5000

export interface LibraryPage {
  items: LibraryPost[]
  page: number
  size: number
  totalElements: number
  totalPages: number
  hasNext: boolean
  hasPrevious: boolean
}

export interface LibrarySearchOptions {
  query?: string
  favorite?: boolean
  hasNote?: boolean
  categoryId?: string
  categoryIds?: string[]
  collectionId?: string
  collectionIds?: string[]
  month?: string
  randomSeed?: number
}

export interface LibraryMonth {
  month: string
  count: number
}

export class LibraryApiError extends Error {
  readonly status: number | null

  constructor(message: string, status: number | null = null) {
    super(message)
    this.name = 'LibraryApiError'
    this.status = status
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function isInstagramUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      (url.hostname === 'instagram.com' || url.hostname.endsWith('.instagram.com')) &&
      url.username.length === 0 &&
      url.password.length === 0
    )
  } catch {
    return false
  }
}

function isLibraryPost(value: unknown): value is LibraryPost {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    isInstagramUrl(value.originalUrl) &&
    typeof value.savedAt === 'string' &&
    Number.isFinite(Date.parse(value.savedAt)) &&
    typeof value.favorite === 'boolean' &&
    (value.creatorUsername === null || typeof value.creatorUsername === 'string') &&
    (value.caption === null || typeof value.caption === 'string')
  )
}

function isLibraryPage(value: unknown, expectedPage: number, expectedSize: number): value is LibraryPage {
  return (
    isObject(value) &&
    Array.isArray(value.items) &&
    value.items.length <= expectedSize &&
    value.items.every(isLibraryPost) &&
    value.page === expectedPage &&
    value.size === expectedSize &&
    isCount(value.totalElements) &&
    isCount(value.totalPages) &&
    typeof value.hasNext === 'boolean' &&
    typeof value.hasPrevious === 'boolean'
  )
}

async function getJson(path: string, options?: RequestInit): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(path, {
      ...options,
      method: options?.method ?? 'GET',
      cache: 'no-store',
    })
  } catch {
    throw new LibraryApiError('Could not connect to ReelNest. Check your connection and retry.')
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new LibraryApiError('This saved post is no longer available.', 404)
    }
    throw new LibraryApiError(
      response.status >= 500
        ? 'The library service is unavailable. Please try again.'
        : 'The library request could not be completed. Please retry.',
      response.status,
    )
  }

  if (response.status === 204) {
    return null
  }

  try {
    return await response.json()
  } catch {
    throw new LibraryApiError('The server returned an unexpected library response.')
  }
}

export async function getLibraryPage(
  page: number,
  size = 20,
  options: LibrarySearchOptions = {},
): Promise<LibraryPage> {
  const params = new URLSearchParams({ page: String(page), size: String(size) })
  if (options.query) {
    params.set('q', options.query)
  }
  if (options.favorite !== undefined) {
    params.set('favorite', String(options.favorite))
  }
  if (options.hasNote !== undefined) {
    params.set('hasNote', String(options.hasNote))
  }
  if (options.categoryId) {
    params.set('categoryId', options.categoryId)
  }
  if (options.categoryIds) {
    for (const categoryId of options.categoryIds) {
      params.append('categoryIds', categoryId)
    }
  }
  if (options.collectionId) {
    params.set('collectionId', options.collectionId)
  }
  if (options.collectionIds) {
    for (const collectionId of options.collectionIds) {
      params.append('collectionIds', collectionId)
    }
  }
  if (options.month) {
    params.set('month', options.month)
    params.set('timeZone', browserTimeZone())
  }
  if (options.randomSeed !== undefined) {
    params.set('order', 'random')
    params.set('seed', String(options.randomSeed))
  }
  const payload = await getJson(`/api/posts?${params.toString()}`)
  if (!isLibraryPage(payload, page, size)) {
    throw new LibraryApiError('The server returned an unexpected library response.')
  }
  return payload
}

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

const isLibraryMonth = (value: unknown): value is LibraryMonth =>
  isObject(value) &&
  typeof value.month === 'string' &&
  /^\d{4}-(0[1-9]|1[0-2])$/.test(value.month) &&
  isCount(value.count)

export async function getLibraryMonths(): Promise<LibraryMonth[]> {
  const params = new URLSearchParams({ timeZone: browserTimeZone() })
  const payload = await getJson(`/api/posts/months?${params.toString()}`)
  if (!Array.isArray(payload) || !payload.every(isLibraryMonth)) {
    throw new LibraryApiError('The server returned an unexpected library response.')
  }
  return payload
}

export async function getLibraryPost(postId: string): Promise<LibraryPost> {
  const payload = await getJson(`/api/posts/${encodeURIComponent(postId)}`)
  if (!isLibraryPost(payload)) {
    throw new LibraryApiError('The server returned unexpected post details.')
  }
  return payload
}

export async function deleteLibraryPost(postId: string): Promise<void> {
  try {
    const payload = await getJson(`/api/posts/${encodeURIComponent(postId)}`, {
      method: 'DELETE',
    })
    if (payload !== null) {
      throw new LibraryApiError('The server returned an unexpected delete response.')
    }
  } catch (cause) {
    if (cause instanceof LibraryApiError && cause.status === 404) {
      return
    }
    throw cause
  }
}

export async function recordPostView(postId: string): Promise<void> {
  const payload = await getJson(`/api/posts/${encodeURIComponent(postId)}/view`, {
    method: 'PUT',
  })
  if (payload !== null) {
    throw new LibraryApiError('The server returned an unexpected view response.')
  }
}

export async function setLibraryPostFavorite(
  postId: string,
  favorite: boolean,
): Promise<LibraryPost> {
  const payload = await getJson(`/api/posts/${encodeURIComponent(postId)}/favorite`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ favorite }),
  })
  if (!isLibraryPost(payload) || payload.id !== postId || payload.favorite !== favorite) {
    throw new LibraryApiError('The server returned unexpected favorite details.')
  }
  return payload
}

function isLibraryPostNote(value: unknown, postId: string): value is LibraryPostNote {
  if (!isObject(value) || value.postId !== postId) {
    return false
  }
  const validNote = value.note === null || (
    typeof value.note === 'string' &&
    value.note.trim().length > 0 &&
    value.note.length <= MAX_NOTE_LENGTH
  )
  const validUpdatedAt = value.updatedAt === null || (
    typeof value.updatedAt === 'string' &&
    Number.isFinite(Date.parse(value.updatedAt))
  )
  return validNote && validUpdatedAt && (value.note === null) === (value.updatedAt === null)
}

export async function getLibraryPostNote(postId: string): Promise<LibraryPostNote> {
  const payload = await getJson(`/api/posts/${encodeURIComponent(postId)}/notes`)
  if (!isLibraryPostNote(payload, postId)) {
    throw new LibraryApiError('The server returned unexpected note details.')
  }
  return payload
}

export async function saveLibraryPostNote(
  postId: string,
  note: string,
): Promise<LibraryPostNote> {
  if (note.trim().length === 0 || note.length > MAX_NOTE_LENGTH) {
    throw new LibraryApiError('A note must contain text and be no longer than 5,000 characters.', 400)
  }
  let payload: unknown
  try {
    payload = await getJson(`/api/posts/${encodeURIComponent(postId)}/notes`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ note }),
    })
  } catch (cause) {
    if (cause instanceof LibraryApiError && cause.status === 400) {
      throw new LibraryApiError('A note must contain text and be no longer than 5,000 characters.', 400)
    }
    throw cause
  }
  if (!isLibraryPostNote(payload, postId) || payload.note !== note) {
    throw new LibraryApiError('The server returned unexpected note details.')
  }
  return payload
}

export async function deleteLibraryPostNote(postId: string): Promise<void> {
  const payload = await getJson(`/api/posts/${encodeURIComponent(postId)}/notes`, {
    method: 'DELETE',
  })
  if (payload !== null) {
    throw new LibraryApiError('The server returned an unexpected note response.')
  }
}

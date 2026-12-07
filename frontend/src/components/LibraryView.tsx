import { useEffect, useState } from 'react'
import type { LibraryMonth, LibraryPage, LibraryPost } from '../api/library'
import {
  getLibraryMonths,
  getLibraryPage,
  getLibraryPost,
  LibraryApiError,
  recordPostView,
  setLibraryPostFavorite,
} from '../api/library'
import { getCategories } from '../api/categories'
import type { Category } from '../api/categories'
import { getCollections } from '../api/collections'
import type { UserCollection } from '../api/collections'
import FavoriteButton from './FavoriteButton'
import ExpandableCaption from './ExpandableCaption'
import PageJump from './PageJump'
import DeletePost from './DeletePost'
import InstagramPostPreview from './InstagramPostPreview'
import PostNoteEditor from './PostNoteEditor'
import CategoryManager from './CategoryManager'
import PostCategoryEditor from './PostCategoryEditor'
import CollectionManager from './CollectionManager'
import PostCollectionEditor from './PostCollectionEditor'
import PostViewer from './PostViewer'
import WatchSessionManager from './WatchSessionManager'

const pageSize = 20

function formatMonth(value: string): string {
  const [year, month] = value.split('-').map(Number)
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
    .format(new Date(year, month - 1, 1))
}

function newShuffleSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000)
}

function isValidSearchQuery(value: string): boolean {
  return (
    value.length <= 200 &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(value) &&
    /[\p{L}\p{N}]/u.test(value)
  )
}

interface LibraryViewProps {
  onOpenImport: () => void
  onLibraryChanged: () => void
}

function formatSavedDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))
}

function SavedDate({ value }: { value: string }) {
  return <time dateTime={value}>Saved {formatSavedDate(value)}</time>
}

function PostDetails({
  postId,
  onBack,
  onFavoriteChanged,
  onDeleted,
  navigationPostIds,
  onNavigatePost,
}: {
  postId: string
  onBack: () => void
  onFavoriteChanged: (post: LibraryPost) => void
  onDeleted: () => void
  navigationPostIds: string[]
  onNavigatePost: (postId: string) => void
}) {
  const [post, setPost] = useState<LibraryPost | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [favoriteBusy, setFavoriteBusy] = useState(false)
  const [favoriteError, setFavoriteError] = useState<string | null>(null)
  const [viewTrackingBusy, setViewTrackingBusy] = useState(true)
  const [viewTrackingError, setViewTrackingError] = useState<string | null>(null)
  const [viewRetryCount, setViewRetryCount] = useState(0)
  const [viewerOpen, setViewerOpen] = useState(false)

  async function handleFavoriteToggle() {
    if (!post || favoriteBusy) {
      return
    }
    setFavoriteBusy(true)
    setFavoriteError(null)
    try {
      const updatedPost = await setLibraryPostFavorite(post.id, !post.favorite)
      setPost(updatedPost)
      onFavoriteChanged(updatedPost)
    } catch (cause) {
      setFavoriteError(
        cause instanceof LibraryApiError
          ? cause.message
          : 'Favorite could not be saved. Please retry.',
      )
    } finally {
      setFavoriteBusy(false)
    }
  }

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    getLibraryPost(postId)
      .then((result) => {
        if (active) {
          setPost(result)
        }
      })
      .catch((cause: unknown) => {
        if (!active) {
          return
        }
        setError(
          cause instanceof LibraryApiError
            ? cause.message
            : 'Post details could not be loaded. Please retry.',
        )
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [postId, retryCount])

  useEffect(() => {
    let active = true
    setViewTrackingBusy(true)
    setViewTrackingError(null)

    recordPostView(postId)
      .catch((cause: unknown) => {
        if (!active) {
          return
        }
        setViewTrackingError(
          cause instanceof LibraryApiError
            ? cause.message
            : 'This view could not be added to your history. Please retry.',
        )
      })
      .finally(() => {
        if (active) {
          setViewTrackingBusy(false)
        }
      })

    return () => {
      active = false
    }
  }, [postId, viewRetryCount])

  if (viewerOpen) {
    if (post?.id === postId && !loading && !error) {
      return (
        <PostViewer
          post={post}
          postType={null}
          creatorUsername={post.creatorUsername}
          caption={post.caption}
          navigationPostIds={navigationPostIds}
          onNavigatePost={onNavigatePost}
          onBack={() => setViewerOpen(false)}
        />
      )
    }

    return (
      <section className="post-viewer" aria-label="Loading post viewer">
        {!error && (loading || post?.id !== postId) && (
          <p className="library-status" role="status">Loading next post…</p>
        )}
        {error && (
          <div className="library-error" role="alert">
            <p>{error}</p>
            <button
              className="secondary-button"
              type="button"
              onClick={() => setRetryCount((value) => value + 1)}
            >
              Retry
            </button>
            <button className="text-button" type="button" onClick={() => setViewerOpen(false)}>
              Back to post details
            </button>
          </div>
        )}
      </section>
    )
  }

  return (
    <section className="post-details" aria-labelledby="post-details-title">
      <button className="text-button" type="button" onClick={onBack}>
        Back to library
      </button>
      {loading && <p className="library-status" role="status">Loading post details…</p>}
      {error && (
        <div className="library-error" role="alert">
          <p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => setRetryCount((value) => value + 1)}>
            Retry
          </button>
        </div>
      )}
      {viewTrackingBusy && <p className="library-status" role="status">Recording this view…</p>}
      {viewTrackingError && (
        <div className="library-error" role="alert">
          <p>{viewTrackingError}</p>
          <button
            className="secondary-button"
            type="button"
            onClick={() => setViewRetryCount((value) => value + 1)}
          >
            Retry view tracking
          </button>
        </div>
      )}
      {post && !loading && !error && (
        <article className="post-detail-card">
          <div className="post-detail-content">
            <p className="eyebrow">Saved post</p>
            <h2 id="post-details-title">Instagram post</h2>
            <dl className="post-metadata">
              <div>
                <dt>Saved</dt>
                <dd><time dateTime={post.savedAt}>{formatSavedDate(post.savedAt)}</time></dd>
              </div>
              <div>
                <dt>Creator</dt>
                <dd>{post.creatorUsername?.trim() || 'Not available in this import'}</dd>
              </div>
              <div>
                <dt>Caption</dt>
                <dd>{post.caption?.trim() || 'Not available in this import'}</dd>
              </div>
              <div>
                <dt>Post type</dt>
                <dd>Not available in this import</dd>
              </div>
            </dl>
            <div className="post-detail-actions">
              <FavoriteButton
                favorite={post.favorite}
                busy={favoriteBusy}
                error={favoriteError}
                onToggle={() => void handleFavoriteToggle()}
              />
              <button
                className="secondary-button"
                type="button"
                onClick={() => setViewerOpen(true)}
              >
                Open post viewer
              </button>
              <a
                className="original-post-link"
                href={post.originalUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open original Instagram post
                <span className="visually-hidden"> in a new tab</span>
              </a>
            </div>
            <div className="post-detail-sections">
              <div className="post-detail-note">
                <PostNoteEditor postId={post.id} />
              </div>
              <div className="post-detail-taxonomy">
                <PostCategoryEditor postId={post.id} />
                <PostCollectionEditor postId={post.id} />
              </div>
            </div>
            <DeletePost postId={post.id} onDeleted={onDeleted} />
          </div>
        </article>
      )}
    </section>
  )
}

function LibraryView({ onOpenImport, onLibraryChanged }: LibraryViewProps) {
  const [page, setPage] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [searchError, setSearchError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [notesOnly, setNotesOnly] = useState(false)
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [collectionIds, setCollectionIds] = useState<string[]>([])
  const [monthFilter, setMonthFilter] = useState('')
  const [months, setMonths] = useState<LibraryMonth[]>([])
  const [shuffleSeed, setShuffleSeed] = useState<number | null>(null)
  const [libraryPage, setLibraryPage] = useState<LibraryPage | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [collections, setCollections] = useState<UserCollection[]>([])
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null)
  const [navigationPostIds, setNavigationPostIds] = useState<string[]>([])
  const [managingCategories, setManagingCategories] = useState(false)
  const [managingCollections, setManagingCollections] = useState(false)
  const [managingWatchSessions, setManagingWatchSessions] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [filterOptionsError, setFilterOptionsError] = useState<string | null>(null)
  const [filterOptionsRetryCount, setFilterOptionsRetryCount] = useState(0)
  const monthsByYear = Array.from(
    months.reduce((groups, item) => {
      const year = item.month.slice(0, 4)
      groups.set(year, [...(groups.get(year) ?? []), item])
      return groups
    }, new Map<string, LibraryMonth[]>()),
  )
  const hasActiveFilters =
    query.length > 0 ||
    favoritesOnly ||
    notesOnly ||
    categoryIds.length > 0 ||
    collectionIds.length > 0 ||
    monthFilter.length > 0 ||
    shuffleSeed !== null
  const selectedFilterCount =
    (favoritesOnly ? 1 : 0) +
    (notesOnly ? 1 : 0) +
    categoryIds.length +
    collectionIds.length

  function clearSearchAndFilters() {
    setPage(0)
    setSearchInput('')
    setSearchError(null)
    setQuery('')
    setFavoritesOnly(false)
    setNotesOnly(false)
    setCategoryIds([])
    setCollectionIds([])
    setMonthFilter('')
    setShuffleSeed(null)
  }
  function handleOpenPost(postId: string, contextPostIds: string[]) {
    setNavigationPostIds(contextPostIds)
    setSelectedPostId(postId)
  }

  function handlePostDeleted() {
    setSelectedPostId(null)
    if (page > 0 && libraryPage?.items.length === 1) {
      setPage(page - 1)
    }
    setRetryCount((value) => value + 1)
    onLibraryChanged()
  }

  function handleFavoriteChanged(updatedPost: LibraryPost) {
    setLibraryPage((currentPage) =>
      currentPage
        ? {
            ...currentPage,
            items: currentPage.items.map((item) =>
              item.id === updatedPost.id ? updatedPost : item,
            ),
          }
        : currentPage,
    )
  }

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    getLibraryPage(page, pageSize, {
      query: query || undefined,
      favorite: favoritesOnly ? true : undefined,
      hasNote: notesOnly ? true : undefined,
      categoryIds: categoryIds.length > 0 ? categoryIds : undefined,
      collectionIds: collectionIds.length > 0 ? collectionIds : undefined,
      month: monthFilter || undefined,
      randomSeed: shuffleSeed ?? undefined,
    })
      .then((result) => {
        if (active) {
          setLibraryPage(result)
        }
      })
      .catch((cause: unknown) => {
        if (!active) {
          return
        }
        setError(
          cause instanceof LibraryApiError
            ? cause.message
            : 'Your library could not be loaded. Please retry.',
        )
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [
    page,
    query,
    favoritesOnly,
    notesOnly,
    categoryIds,
    collectionIds,
    monthFilter,
    shuffleSeed,
    retryCount,
  ])

  useEffect(() => {
    let active = true
    getLibraryMonths()
      .then((result) => {
        if (active) {
          setMonths(result)
        }
      })
      .catch(() => {
        if (active) {
          setMonths([])
        }
      })
    return () => {
      active = false
    }
  }, [retryCount])

  useEffect(() => {
    let active = true
    setFilterOptionsError(null)

    Promise.all([getCategories(), getCollections()])
      .then(([categoryList, collectionList]) => {
        if (active) {
          setCategories(categoryList)
          setCollections(collectionList)
        }
      })
      .catch(() => {
        if (!active) {
          return
        }
        setFilterOptionsError(
          'Search filters could not be loaded. Retry to use category and collection filters.',
        )
      })

    return () => {
      active = false
    }
  }, [filterOptionsRetryCount])

  return (
    <section
      className="library-section"
      id="library"
      aria-labelledby={
        selectedPostId
          ? 'post-details-title'
          : managingCategories
            ? 'categories-title'
            : managingCollections
              ? 'collection-manager-title'
              : managingWatchSessions
                ? 'watch-sessions-title'
                : 'library-title'
      }
    >
      {selectedPostId ? (
        <PostDetails
          postId={selectedPostId}
          onBack={() => setSelectedPostId(null)}
          onFavoriteChanged={handleFavoriteChanged}
          onDeleted={handlePostDeleted}
          navigationPostIds={navigationPostIds}
          onNavigatePost={setSelectedPostId}
        />
      ) : managingCategories ? (
        <CategoryManager
          onBack={() => setManagingCategories(false)}
        />
      ) : managingCollections ? (
        <CollectionManager
          onBack={() => setManagingCollections(false)}
          onOpenPost={handleOpenPost}
        />
      ) : managingWatchSessions ? (
        <WatchSessionManager
          availablePosts={libraryPage?.items ?? []}
          onBack={() => setManagingWatchSessions(false)}
        />
      ) : (
        <>
          <div className="library-heading">
            <div>
              <p className="eyebrow">Your library</p>
              <h2 id="library-title">Saved posts</h2>
            </div>
            <div className="library-heading-actions">
              {!loading && libraryPage && libraryPage.totalElements > 0 && (
                <p className="library-total">
                  {libraryPage.totalElements} {libraryPage.totalElements === 1 ? 'post' : 'posts'}
                </p>
              )}
              <button
                className="secondary-button"
                type="button"
                onClick={() => setManagingCategories(true)}
              >
                Manage categories
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={() => setManagingCollections(true)}
              >
                Manage collections
              </button>
              <button
                className="secondary-button"
                type="button"
                onClick={() => setManagingWatchSessions(true)}
              >
                Watch sessions
              </button>
            </div>
          </div>

          <div className="library-search">
            <form
              className="library-search-form"
              role="search"
              onSubmit={(event) => {
                event.preventDefault()
                const normalizedQuery = searchInput.trim()
                if (normalizedQuery && !isValidSearchQuery(normalizedQuery)) {
                  setSearchError(
                    'Search must include letters or numbers, contain no control characters, '
                      + 'and be no longer than 200 characters.',
                  )
                  return
                }
                setSearchError(null)
                setPage(0)
                setQuery(normalizedQuery)
              }}
            >
              <label htmlFor="library-search-input">Search saved posts</label>
              <div className="library-search-row">
                <input
                  id="library-search-input"
                  type="search"
                  maxLength={200}
                  value={searchInput}
                  onChange={(event) => {
                    setSearchInput(event.target.value)
                    setSearchError(null)
                  }}
                />
                <button className="import-button" type="submit">Search</button>
              </div>
              {searchError && <p className="search-error" role="alert">{searchError}</p>}
            </form>
            <div className="library-filter-controls">
              <details className="library-filter-panel">
                <summary>
                  Filters
                  {selectedFilterCount > 0 && (
                    <span className="library-filter-count">{selectedFilterCount}</span>
                  )}
                </summary>
                <div className="library-filter-panel-content">
                  <fieldset>
                    <legend>Status</legend>
                    <label className="library-checkbox-row">
                      <input
                        type="checkbox"
                        checked={favoritesOnly}
                        onChange={(event) => {
                          setPage(0)
                          setFavoritesOnly(event.target.checked)
                        }}
                      />
                      <span>Favorites only</span>
                    </label>
                    <label className="library-checkbox-row">
                      <input
                        type="checkbox"
                        checked={notesOnly}
                        onChange={(event) => {
                          setPage(0)
                          setNotesOnly(event.target.checked)
                        }}
                      />
                      <span>With personal note</span>
                    </label>
                  </fieldset>
                  <fieldset disabled={Boolean(filterOptionsError)}>
                    <legend>Categories</legend>
                    {categories.map((category) => (
                      <label className="library-checkbox-row" key={category.id}>
                        <input
                          type="checkbox"
                          checked={categoryIds.includes(category.id)}
                          onChange={(event) => {
                            setPage(0)
                            setCategoryIds((current) =>
                              event.target.checked
                                ? [...current, category.id]
                                : current.filter((id) => id !== category.id),
                            )
                          }}
                        />
                        <span>{category.name}</span>
                      </label>
                    ))}
                  </fieldset>
                  <fieldset disabled={Boolean(filterOptionsError)}>
                    <legend>Collections</legend>
                    {collections.map((collection) => (
                      <label className="library-checkbox-row" key={collection.id}>
                        <input
                          type="checkbox"
                          checked={collectionIds.includes(collection.id)}
                          onChange={(event) => {
                            setPage(0)
                            setCollectionIds((current) =>
                              event.target.checked
                                ? [...current, collection.id]
                                : current.filter((id) => id !== collection.id),
                            )
                          }}
                        />
                        <span>{collection.name}</span>
                      </label>
                    ))}
                  </fieldset>
                </div>
              </details>
              <label>
                Saved month
                <select
                  value={monthFilter}
                  onChange={(event) => {
                    setPage(0)
                    setMonthFilter(event.target.value)
                  }}
                >
                  <option value="">All months</option>
                  {monthsByYear.map(([year, yearMonths]) => (
                    <optgroup key={year} label={year}>
                      {yearMonths.map((item) => (
                        <option key={item.month} value={item.month}>
                          {formatMonth(item.month)} ({item.count})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="switch-control">
                <input
                  type="checkbox"
                  role="switch"
                  checked={shuffleSeed !== null}
                  onChange={(event) => {
                    setPage(0)
                    setShuffleSeed(event.target.checked ? newShuffleSeed() : null)
                  }}
                />
                <span className="switch-track" aria-hidden="true" />
                <span>Random order</span>
              </label>
              {hasActiveFilters && (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={clearSearchAndFilters}
                >
                  Clear search and filters
                </button>
              )}
            </div>
            {filterOptionsError && (
              <div className="filter-options-error" role="alert">
                <p>{filterOptionsError}</p>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setFilterOptionsRetryCount((value) => value + 1)}
                >
                  Retry filters
                </button>
              </div>
            )}
          </div>

          {loading && <p className="library-status" role="status">Loading your library…</p>}
          {error && (
            <div className="library-error" role="alert">
              <p>{error}</p>
              <button className="secondary-button" type="button" onClick={() => setRetryCount((value) => value + 1)}>
                Retry
              </button>
            </div>
          )}
          {!loading && !error && libraryPage?.totalElements === 0 && !hasActiveFilters && (
            <div className="library-empty">
              <h3>Your library is empty</h3>
              <p>Import your saved-post export to see posts here.</p>
              <button className="import-button" type="button" onClick={onOpenImport}>
                Import saved posts
              </button>
            </div>
          )}
          {!loading && !error && libraryPage?.totalElements === 0 && hasActiveFilters && (
            <div className="library-empty">
              <h3>No matching posts</h3>
              <p>Try another search or clear the current filters.</p>
              <button
                className="secondary-button"
                type="button"
                onClick={clearSearchAndFilters}
              >
                Clear search and filters
              </button>
            </div>
          )}
          {!loading && !error && libraryPage && libraryPage.totalElements > 0 && libraryPage.items.length === 0 && (
            <div className="library-empty">
              <h3>No posts on this page</h3>
              <p>This page is outside the current library results.</p>
              <button className="secondary-button" type="button" onClick={() => setPage(0)}>
                Return to the first page
              </button>
            </div>
          )}
          {!loading && !error && libraryPage && libraryPage.items.length > 0 && (
            <>
              <div className="library-grid">
                {libraryPage.items.map((post) => (
                  <LibraryPostCard
                    key={post.id}
                    post={post}
                    onOpen={() => handleOpenPost(
                      post.id,
                      libraryPage.items.map((item) => item.id),
                    )}
                    onFavoriteChanged={handleFavoriteChanged}
                  />
                ))}
              </div>
              {libraryPage.totalPages > 1 && (
                <nav className="pagination" aria-label="Library pages">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={!libraryPage.hasPrevious}
                    onClick={() => setPage((value) => Math.max(0, value - 1))}
                  >
                    Previous
                  </button>
                  <PageJump
                    page={libraryPage.page}
                    totalPages={libraryPage.totalPages}
                    onJump={setPage}
                  />
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={!libraryPage.hasNext}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}

function LibraryPostCard({
  post,
  onOpen,
  onFavoriteChanged,
}: {
  post: LibraryPost
  onOpen: () => void
  onFavoriteChanged: (post: LibraryPost) => void
}) {
  const [favoriteBusy, setFavoriteBusy] = useState(false)
  const [favoriteError, setFavoriteError] = useState<string | null>(null)

  async function handleFavoriteToggle() {
    if (favoriteBusy) {
      return
    }
    setFavoriteBusy(true)
    setFavoriteError(null)
    try {
      const updatedPost = await setLibraryPostFavorite(post.id, !post.favorite)
      onFavoriteChanged(updatedPost)
    } catch (cause) {
      setFavoriteError(
        cause instanceof LibraryApiError
          ? cause.message
          : 'Favorite could not be saved. Please retry.',
      )
    } finally {
      setFavoriteBusy(false)
    }
  }

  return (
    <article className="library-post-card">
      <InstagramPostPreview originalUrl={post.originalUrl} />
      <div className="library-post-content">
        <SavedDate value={post.savedAt} />
        {post.caption && <ExpandableCaption caption={post.caption} />}
        <div className="library-post-actions">
          <button className="secondary-button" type="button" onClick={onOpen}>
            View post details
          </button>
          <FavoriteButton
            favorite={post.favorite}
            busy={favoriteBusy}
            error={favoriteError}
            onToggle={() => void handleFavoriteToggle()}
          />
        </div>
      </div>
    </article>
  )
}

export default LibraryView

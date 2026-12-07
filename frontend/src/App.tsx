import { useEffect, useState } from 'react'
import { getLatestImport } from './api/imports'
import type { ImportSummary } from './api/imports'
import { getLibraryPage } from './api/library'
import DataCleanup from './components/DataCleanup'
import ImportPanel from './components/ImportPanel'
import LastImportInfo from './components/LastImportInfo'
import LibraryView from './components/LibraryView'

type Theme = 'system' | 'light' | 'dark'

const themeStorageKey = 'reelnest-theme'

function getInitialTheme(): Theme {
  const savedTheme = window.localStorage.getItem(themeStorageKey)
  return savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system'
}

function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme)
  const [libraryRefreshKey, setLibraryRefreshKey] = useState(0)
  const [importPanelKey, setImportPanelKey] = useState(0)
  const [libraryCount, setLibraryCount] = useState<number | null | undefined>(undefined)
  const [countVersion, setCountVersion] = useState(0)
  const [dataPanelOpen, setDataPanelOpen] = useState(false)
  const [lastImport, setLastImport] = useState<ImportSummary | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem(themeStorageKey, theme)
  }, [theme])

  useEffect(() => {
    let active = true
    getLibraryPage(0, 1)
      .then((page) => {
        if (active) {
          setLibraryCount(page.totalElements)
        }
      })
      .catch(() => {
        if (active) {
          setLibraryCount(null)
        }
      })
    return () => {
      active = false
    }
  }, [libraryRefreshKey, countVersion])

  useEffect(() => {
    let active = true
    getLatestImport()
      .then((summary) => {
        if (active) {
          setLastImport(summary)
        }
      })
      .catch(() => {
        if (active) {
          setLastImport(null)
        }
      })
    return () => {
      active = false
    }
  }, [libraryRefreshKey])

  const countKnown = libraryCount !== undefined
  const hasPosts = typeof libraryCount === 'number' && libraryCount > 0
  const importVisible = !hasPosts || dataPanelOpen

  function handleOpenImport() {
    document.getElementById('import')?.scrollIntoView({ behavior: 'smooth' })
  }

  function handleToggleDataPanel() {
    const nextOpen = !dataPanelOpen
    setDataPanelOpen(nextOpen)
    if (nextOpen) {
      window.setTimeout(handleOpenImport, 0)
    }
  }

  function handleImportComplete() {
    setDataPanelOpen(true)
    setLibraryRefreshKey((value) => value + 1)
  }

  function handleCleaned() {
    setDataPanelOpen(false)
    setImportPanelKey((value) => value + 1)
    setLibraryRefreshKey((value) => value + 1)
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="ReelNest home">
          <span className="brand-mark" aria-hidden="true">
            <span />
          </span>
          <span className="brand-name">ReelNest</span>
        </a>
        <nav className="topnav" aria-label="Main navigation">
          <a href="#library">Library</a>
          {hasPosts ? (
            <button
              className="topnav-button"
              type="button"
              aria-expanded={dataPanelOpen}
              aria-controls="import"
              onClick={handleToggleDataPanel}
            >
              Manage data
            </button>
          ) : (
            <a href="#import">Import</a>
          )}
        </nav>
        <label className="theme-picker">
          <span>Appearance</span>
          <select
            aria-label="Color theme"
            value={theme}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'system' || value === 'light' || value === 'dark') {
                setTheme(value)
              }
            }}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </header>

      <section
        className={hasPosts ? 'data-panel' : 'welcome'}
        aria-labelledby={hasPosts ? undefined : 'welcome-title'}
        hidden={!countKnown}
      >
        {!hasPosts && <p className="eyebrow">A little less scrolling</p>}
        {!hasPosts && <h1 id="welcome-title">Your saved reels. Finally at home.</h1>}
        {!hasPosts && (
          <p className="welcome-copy">
            A cozy, personal home for everything you save — without the endless
            scroll.
          </p>
        )}

        <div
          className="import-card"
          id="import"
          aria-labelledby="import-title"
          hidden={!importVisible}
        >
          <span className="empty-mark" aria-hidden="true">
            <span />
          </span>
          <h2 id="import-title">
            {hasPosts ? 'Update your saved posts' : 'Bring your saved posts home'}
          </h2>
          <p>
            {hasPosts
              ? 'Import a newer Instagram saved-post export to add new posts and update existing ones, or clean up everything to start over.'
              : 'Start with your Instagram saved-post export. ReelNest will keep the source details and show a summary before you continue.'}
          </p>
          {lastImport && <LastImportInfo summary={lastImport} />}
          <ImportPanel key={importPanelKey} onImportComplete={handleImportComplete} />
          <DataCleanup onCleaned={handleCleaned} />
          {hasPosts && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => setDataPanelOpen(false)}
            >
              Close
            </button>
          )}
        </div>
      </section>

      <LibraryView
        key={libraryRefreshKey}
        onOpenImport={handleOpenImport}
        onLibraryChanged={() => setCountVersion((value) => value + 1)}
      />

      <footer className="footer">
        <span>ReelNest</span>
        <span>Less scrolling. More living.</span>
      </footer>
    </main>
  )
}

export default App

import { useEffect, useRef, useState } from 'react'
import { CleanupApiError, clearLibraryData } from '../api/dataCleanup'

interface DataCleanupProps {
  onCleaned: () => void
}

function DataCleanup({ onCleaned }: DataCleanupProps) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (confirming) {
      cancelRef.current?.focus()
    }
  }, [confirming])

  useEffect(() => {
    if (!confirming || busy) {
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeDialog()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [confirming, busy])

  function closeDialog() {
    setConfirming(false)
    triggerRef.current?.focus()
  }

  async function handleConfirm() {
    setBusy(true)
    setError(null)
    try {
      await clearLibraryData()
      setConfirming(false)
      setNotice('All data was removed. You can load a fresh export now.')
      onCleaned()
    } catch (cause) {
      setError(
        cause instanceof CleanupApiError
          ? cause.message
          : 'Your data could not be cleaned up. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="data-cleanup">
      <p>
        Want to start over? Clean up removes every imported post, favorite, note,
        category, collection, and watch session.
      </p>
      <button
        ref={triggerRef}
        className="cleanup-button"
        type="button"
        onClick={() => {
          setNotice(null)
          setError(null)
          setConfirming(true)
        }}
      >
        Clean up data
      </button>
      {notice && (
        <p className="submission-status" role="status" aria-live="polite">
          {notice}
        </p>
      )}

      {confirming && (
        <div className="cleanup-backdrop">
          <div
            className="cleanup-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cleanup-title"
            aria-describedby="cleanup-description"
          >
            <h2 id="cleanup-title">Clean up all data?</h2>
            <p id="cleanup-description">
              This permanently deletes everything stored in ReelNest, including
              your imported posts, favorites, notes, categories, collections, and
              watch sessions. This cannot be undone. Your original Instagram
              export file is not affected.
            </p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="cleanup-actions">
              <button
                ref={cancelRef}
                className="cleanup-cancel"
                type="button"
                disabled={busy}
                onClick={closeDialog}
              >
                Cancel
              </button>
              <button
                className="cleanup-confirm"
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm()}
              >
                {busy ? 'Cleaning up…' : 'Yes, delete everything'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default DataCleanup

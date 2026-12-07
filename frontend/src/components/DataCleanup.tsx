import { useRef, useState } from 'react'
import { CleanupApiError, clearLibraryData } from '../api/dataCleanup'
import ConfirmDialog from './ConfirmDialog'

interface DataCleanupProps {
  onCleaned: () => void
}

function DataCleanup({ onCleaned }: DataCleanupProps) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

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
        <ConfirmDialog
          title="Clean up all data?"
          description="This permanently deletes everything stored in ReelNest, including your imported posts, favorites, notes, categories, collections, and watch sessions. This cannot be undone. Your original Instagram export file is not affected."
          confirmLabel="Yes, delete everything"
          busyLabel="Cleaning up…"
          busy={busy}
          error={error}
          onConfirm={() => void handleConfirm()}
          onCancel={closeDialog}
        />
      )}
    </div>
  )
}

export default DataCleanup

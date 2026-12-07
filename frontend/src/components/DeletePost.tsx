import { useRef, useState } from 'react'
import { deleteLibraryPost, LibraryApiError } from '../api/library'
import ConfirmDialog from './ConfirmDialog'

interface DeletePostProps {
  postId: string
  onDeleted: () => void
}

function TrashIcon() {
  return (
    <svg
      className="danger-button-icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  )
}

function DeletePost({ postId, onDeleted }: DeletePostProps) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  function closeDialog() {
    setConfirming(false)
    triggerRef.current?.focus()
  }

  async function handleConfirm() {
    setBusy(true)
    setError(null)
    try {
      await deleteLibraryPost(postId)
      setConfirming(false)
      onDeleted()
    } catch (cause) {
      setError(
        cause instanceof LibraryApiError
          ? cause.message
          : 'This post could not be deleted. Please try again.',
      )
      setBusy(false)
    }
  }

  return (
    <div className="delete-post">
      <button
        ref={triggerRef}
        className="danger-button"
        type="button"
        onClick={() => {
          setError(null)
          setConfirming(true)
        }}
      >
        <TrashIcon />
        Delete post
      </button>
      {confirming && (
        <ConfirmDialog
          title="Delete this post?"
          description="This permanently removes the post from ReelNest, along with its favorite, note, categories, collections, and watch-session entries. This cannot be undone. The post on Instagram is not affected, and importing an export that still contains it will add it back."
          confirmLabel="Yes, delete post"
          busyLabel="Deleting…"
          busy={busy}
          error={error}
          onConfirm={() => void handleConfirm()}
          onCancel={closeDialog}
        />
      )}
    </div>
  )
}

export default DeletePost

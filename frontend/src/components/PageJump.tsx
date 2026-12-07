import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

interface PageJumpProps {
  page: number
  totalPages: number
  onJump: (page: number) => void
}

function PageJump({ page, totalPages, onJump }: PageJumpProps) {
  const [value, setValue] = useState(String(page + 1))

  useEffect(() => {
    setValue(String(page + 1))
  }, [page])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const requested = Number.parseInt(value, 10)
    if (!Number.isFinite(requested)) {
      setValue(String(page + 1))
      return
    }
    const target = Math.min(Math.max(requested, 1), totalPages)
    setValue(String(target))
    if (target !== page + 1) {
      onJump(target - 1)
    }
  }

  return (
    <form className="page-jump" onSubmit={handleSubmit}>
      <label htmlFor="page-jump-input">Page</label>
      <input
        id="page-jump-input"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        aria-label="Go to page"
        value={value}
        onChange={(event) => setValue(event.target.value.replace(/\D/g, '').slice(0, 5))}
        onFocus={(event) => event.target.select()}
      />
      <span>of {totalPages}</span>
      <button className="secondary-button" type="submit">Go</button>
      <span className="visually-hidden" role="status">
        Page {page + 1} of {totalPages}
      </span>
    </form>
  )
}

export default PageJump

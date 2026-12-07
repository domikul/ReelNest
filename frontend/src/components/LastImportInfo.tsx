import type { ImportSummary } from '../api/imports'

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function LastImportInfo({ summary }: { summary: ImportSummary }) {
  return (
    <p className="last-import" aria-live="polite">
      Last upload:{' '}
      <time dateTime={summary.createdAt}>{dateFormat.format(new Date(summary.createdAt))}</time>
      <span className="last-import-counts">
        {' '}
        · {summary.addedCount} added, {summary.updatedCount} updated
        {summary.errorCount > 0 ? `, ${summary.errorCount} with errors` : ''}
      </span>
    </p>
  )
}

export default LastImportInfo

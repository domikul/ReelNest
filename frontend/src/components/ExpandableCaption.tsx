import { useId, useState } from 'react'

const collapsedCharacterLimit = 160
const collapsedLineLimit = 3

function isLong(caption: string): boolean {
  return (
    caption.length > collapsedCharacterLimit ||
    caption.split('\n').length > collapsedLineLimit
  )
}

function ExpandableCaption({ caption }: { caption: string }) {
  const [expanded, setExpanded] = useState(false)
  const captionId = useId()
  const collapsible = isLong(caption)

  return (
    <div className="library-post-caption-block">
      <p
        id={captionId}
        className={`library-post-caption${collapsible && !expanded
          ? ' library-post-caption--collapsed'
          : ''}`}
      >
        {caption}
      </p>
      {collapsible && (
        <button
          className="caption-toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls={captionId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}

export default ExpandableCaption

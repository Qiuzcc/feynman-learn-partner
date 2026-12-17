export type RunningIndicatorProps = Record<string, never>

export function RunningIndicator(_props: RunningIndicatorProps) {
  return (
    <span
      role="img"
      aria-label="运行中"
      title="运行中"
      className="text-primary flex size-4 shrink-0 items-center justify-center"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
      >
        <rect
          className="running-indicator-bar origin-center animate-running-breathe motion-reduce:animate-none"
          x="2"
          y="6"
          width="2.4"
          height="4"
          rx="1.2"
        />
        <rect
          className="running-indicator-bar origin-center animate-running-breathe motion-reduce:animate-none [animation-delay:-0.18s]"
          x="6.8"
          y="3"
          width="2.4"
          height="10"
          rx="1.2"
        />
        <rect
          className="running-indicator-bar origin-center animate-running-breathe motion-reduce:animate-none [animation-delay:-0.36s]"
          x="11.6"
          y="6"
          width="2.4"
          height="4"
          rx="1.2"
        />
      </svg>
    </span>
  )
}

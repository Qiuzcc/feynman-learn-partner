import { useId } from 'react'

export function Listener({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg
      className={className}
      viewBox="0 0 132 120"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${id}-mint`} cx=".42" cy=".28" r=".78">
          <stop stopColor="#f1fffb" />
          <stop offset=".55" stopColor="#b7f3e1" />
          <stop offset=".86" stopColor="#73d9c9" />
          <stop offset="1" stopColor="#50b5b9" />
        </radialGradient>
        <linearGradient id={`${id}-headband`} x2="0" y2="1">
          <stop stopColor="#54bfaf" />
          <stop offset="1" stopColor="#166467" />
        </linearGradient>
        <linearGradient id={`${id}-cushion`} x2=".4" y2="1">
          <stop stopColor="#5aded0" />
          <stop offset=".5" stopColor="#26a8a1" />
          <stop offset="1" stopColor="#14797e" />
        </linearGradient>
        <g id={`${id}-earpad`}>
          <rect
            x="2"
            y="58"
            width="20"
            height="30"
            rx="10"
            fill={`url(#${id}-headband)`}
          />
          <rect x="8" y="51" width="17" height="43" rx="8.5" fill="#16585f" />
          <rect
            x="7"
            y="51"
            width="14"
            height="42"
            rx="7"
            fill={`url(#${id}-cushion)`}
          />
          <path
            d="M10 73V59q0-4 4-5"
            stroke="#d2fff6"
            opacity=".63"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      </defs>
      <path
        d="M11 69V58C11-11 121-11 121 58V69"
        stroke={`url(#${id}-headband)`}
        strokeWidth="9"
      />
      <path
        d="M14 42C28-9 104-9 118 42"
        stroke="#d2fff9"
        strokeWidth="2"
        opacity=".72"
      />
      <rect
        x="18"
        y="19"
        width="96"
        height="90"
        rx="33"
        fill={`url(#${id}-mint)`}
        stroke="#fff"
        strokeOpacity=".65"
      />
      <path
        d="M32 40q7-14 25-14"
        stroke="white"
        strokeWidth="4"
        opacity=".74"
        strokeLinecap="round"
      />
      <use href={`#${id}-earpad`} />
      <use href={`#${id}-earpad`} transform="translate(132 0) scale(-1 1)" />
      <g stroke="#155960" strokeLinecap="round">
        <path d="M41 61q6 8 13 0m24 0q6 8 13 0" strokeWidth="4" />
        <path d="M60 73q6 6 12 0" strokeWidth="3" />
      </g>
      <g fill="#ffa49c" opacity=".56">
        <ellipse cx="41" cy="73" rx="6.5" ry="3.4" />
        <ellipse cx="91" cy="73" rx="6.5" ry="3.4" />
      </g>
    </svg>
  )
}

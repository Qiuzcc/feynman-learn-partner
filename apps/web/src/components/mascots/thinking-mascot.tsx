import { useId } from 'react'
import { MintGradient } from './mint-gradient'

export function ThinkingMascot({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg
      className={className}
      focusable="false"
      aria-hidden="true"
      viewBox="0 0 148 130"
      fill="none"
    >
      <defs>
        <MintGradient
          id={`${id}-mint`}
          cx=".36"
          cy=".24"
          r=".82"
          midtone={0.5}
        />
        <linearGradient id={`${id}-light`} x1="0" y1="0" x2=".52" y2="1">
          <stop stopColor="#fff5a9" />
          <stop offset="1" stopColor="#ffc442" />
        </linearGradient>
        <radialGradient id={`${id}-palm`} cx=".44" cy=".25" r=".83">
          <stop stopColor="#e7fff8" />
          <stop offset=".6" stopColor="#a7efdc" />
          <stop offset="1" stopColor="#5dc6bf" />
        </radialGradient>
      </defs>
      <ellipse cx="65" cy="123" rx="39" ry="4" fill="#219a99" opacity=".12" />
      <g transform="rotate(-7 63 73)">
        <rect
          x="17"
          y="27"
          width="96"
          height="90"
          rx="33"
          fill={`url(#${id}-mint)`}
          stroke="#fff"
          strokeOpacity=".75"
          strokeWidth="1.6"
        />
        <path
          d="M31 48q7-14 25-14"
          stroke="white"
          strokeWidth="4.5"
          opacity=".8"
          strokeLinecap="round"
        />
        <g fill="#155960">
          <rect x="50" y="60" width="9.5" height="15" rx="4.75" />
          <rect x="85" y="60" width="9.5" height="15" rx="4.75" />
        </g>
        <g fill="white">
          <circle cx="56" cy="64" r="1.9" />
          <circle cx="91" cy="64" r="1.9" />
        </g>
        <g fill="#ffa49c" opacity=".63">
          <ellipse cx="43" cy="82" rx="8" ry="4" />
          <ellipse cx="98" cy="82" rx="7.5" ry="4" />
        </g>
        <path
          d="M63 83q6 6 13-1m2-28q5-5 12-3"
          stroke="#155960"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M83 113q-13-7-11-17 2-9 11-10 11 3 13 15"
          fill="#409f99"
          opacity=".3"
        />
        <path
          d="M86 121C80 117 77 111 76 105L73 94C70 86 81 82 85 90L89 96C102 91 111 100 108 110C106 119 97 126 86 121Z"
          fill={`url(#${id}-palm)`}
          stroke="#61c2b6"
          strokeWidth="1.5"
        />
        <path
          d="M90 98q5-2 9 0"
          stroke="#f5fff9"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </g>
      <g
        transform="rotate(17 119 23)"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path
          d="M113 34c0-7-8-7-8-16a14 14 0 0 1 28 0c0 9-8 10-8 16Z"
          fill={`url(#${id}-light)`}
          stroke="#f3a62c"
          strokeWidth="1.6"
        />
        <path d="M119 33V23l-4-5m4 5 4-5" stroke="#ec9223" strokeWidth="2.3" />
        <path d="M110 16q1-6 6-7" stroke="#fff" strokeWidth="3" />
        <path d="M114 37h10m-8 4h6" stroke="#bd7626" strokeWidth="3.1" />
        <path
          d="M98 19h-4m7-11-4-3m43 14h4m-7-11 4-3"
          stroke="#f3ae36"
          strokeWidth="3.3"
        />
      </g>
      <path
        d="M16 21q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11Z"
        fill="#89acff"
      />
      <path d="M129 66q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z" fill="#57bfae" />
      <circle cx="10" cy="85" r="3.2" fill="#90b4ff" />
    </svg>
  )
}

import { useId } from 'react'

export function ReadingMascot() {
  const id = useId()
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 right-[7%] w-[27%] max-w-[140px] -translate-y-1/2 before:absolute before:-inset-[6%] before:rounded-full before:border before:border-[#85cfc85e] after:absolute after:-inset-[24%] after:rounded-full after:border after:border-[#85cfc82f] @max-[761px]:right-[5%] @max-[381px]:right-[1%] @max-[381px]:w-[24%]"
    >
      <svg
        focusable="false"
        className="relative w-full drop-shadow-[0_9px_10px_#308c892a]"
        viewBox="0 0 160 154"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={id + '-mint'} cx=".4" cy=".24" r=".8">
            <stop stopColor="#f1fffb" />
            <stop offset=".48" stopColor="#b7f3e1" />
            <stop offset=".86" stopColor="#73d9c9" />
            <stop offset="1" stopColor="#50b5b9" />
          </radialGradient>
          <linearGradient id={id + '-cover'} x1="0" y1="0" x2=".8" y2="1">
            <stop stopColor="#709ffc" />
            <stop offset="1" stopColor="#2855d4" />
          </linearGradient>
          <linearGradient id={id + '-page'} x1="0" y1="0" x2="1" y2=".1">
            <stop stopColor="#eef7ff" />
            <stop offset=".5" stopColor="white" />
            <stop offset=".95" stopColor="#d5e6ff" />
            <stop offset="1" stopColor="#b2cafa" />
          </linearGradient>
          <g id={id + '-half'}>
            <path
              d="M80 104Q60 89 20 88Q14 88 16 95L21 133Q21 137 26 137Q55 136 80 146Z"
              fill={'url(#' + id + '-cover)'}
              stroke="#375dcc"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path
              d="M80 100Q58 88 23 85L26 132Q54 130 80 141Z"
              fill="#bed2ff"
              stroke="white"
              strokeWidth="1.5"
            />
            <path
              d="M80 100Q61 85 27 83L30 128Q56 128 80 140Z"
              fill={'url(#' + id + '-page)'}
              stroke="white"
              strokeLinejoin="round"
            />
            <path
              d="M40 96q15 2 29 9m-28-1q15 2 28 9m-27-1q15 2 22 6"
              stroke="#a2bfe8"
              strokeLinecap="round"
              strokeWidth="2.3"
            />
            <ellipse
              cx="21"
              cy="115"
              rx="11"
              ry="13"
              transform="rotate(-23 21 115)"
              fill={'url(#' + id + '-mint)'}
              stroke="#65c6b8"
            />
          </g>
        </defs>
        <rect
          x="26"
          y="16"
          width="108"
          height="101"
          rx="39"
          fill={'url(#' + id + '-mint)'}
          stroke="#fff"
          strokeOpacity=".8"
        />
        <path
          d="M42 39q7-15 27-15"
          stroke="white"
          strokeWidth="5"
          opacity=".77"
          strokeLinecap="round"
        />
        <g stroke="#165b61" strokeLinecap="round">
          <path d="M52 65q6 9 14 0m28 0q7 9 14 0" strokeWidth="4" />
          <path d="M74 78q6 6 12 0" strokeWidth="3" />
        </g>
        <g fill="#ffa49c" opacity=".65">
          <ellipse cx="49" cy="77" rx="7" ry="3.8" />
          <ellipse cx="111" cy="77" rx="7" ry="3.8" />
        </g>
        <use href={'#' + id + '-half'} />
        <use
          href={'#' + id + '-half'}
          transform="translate(160 0) scale(-1 1)"
        />
        <path d="M107 87L116 85V107L111 104L107 109Z" fill="#ffb950" />
        <path d="M143 10q1 9 9 10-8 1-9 10-1-9-9-10 8-1 9-10" fill="#50bbaa" />
        <path d="M15 40q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8" fill="#87afff" />
      </svg>
    </div>
  )
}

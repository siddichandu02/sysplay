/**
 * The SysPlay mark and wordmark. The mark is a tiny system: one node fanning
 * out to two, drawn in three topic colors, with a packet resting on the link.
 * On hover the packet slides along to the next node.
 */

/** Logo mark plus wordmark. Decorative; the wrapping link carries the name. */
export function Logo() {
  return (
    <span className="group flex items-center gap-2.5" aria-hidden="true">
      <svg viewBox="0 0 28 28" className="size-7 overflow-visible">
        <path
          d="M7 14 C 13 14, 14 7, 21 7 M7 14 C 13 14, 14 21, 21 21"
          fill="none"
          stroke="var(--sp-line-strong)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="7" cy="14" r="4" fill="var(--sp-messaging)" />
        <circle cx="21" cy="7" r="3.2" fill="var(--sp-networking)" />
        <circle cx="21" cy="21" r="3.2" fill="var(--sp-storage)" />
        <circle
          cx="14"
          cy="10.6"
          r="1.6"
          fill="var(--sp-ink)"
          className="transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-[5px] group-hover:-translate-y-[3px] motion-reduce:transition-none"
        />
      </svg>
      {/* The wordmark gives way to the nav on the narrowest phones. */}
      <span className="hidden font-display text-lg font-semibold tracking-tight min-[400px]:inline">
        SysPlay
      </span>
    </span>
  );
}

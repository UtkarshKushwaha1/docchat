/** Monochrome mark: a page with a quote mark cut into it. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
        <rect x="3" y="2" width="18" height="20" rx="4" fill="#fff" />
        <path d="M8.5 9.5h2.5v2.6c0 1.5-.8 2.6-2.3 3l-.4-1c.7-.3 1-.8 1-1.4H8.5V9.5Zm5 0H16v2.6c0 1.5-.8 2.6-2.3 3l-.4-1c.7-.3 1-.8 1-1.4h-.8V9.5Z" fill="#000" />
      </svg>
      DocChat
    </span>
  );
}

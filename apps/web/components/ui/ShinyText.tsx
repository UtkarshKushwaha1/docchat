/** Muted text with a light band sweeping across it (in the spirit of ReactBits' Shiny Text). */
export function ShinyText({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`shiny-text ${className}`}>{children}</span>;
}

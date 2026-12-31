interface LogoProps {
  /** Height of the square mark in pixels. */
  size?: number;
  /** Show the Terressamation wordmark next to the mark. */
  wordmark?: boolean;
  /** Render only the square mark. */
  markOnly?: boolean;
  className?: string;
}

/**
 * Terressamation brand mark: a warm ink tile with three cream tiles and one lime plus.
 * Matches public/favicon.svg.
 */
export function Logo({ size = 32, wordmark = true, markOnly = false, className = '' }: LogoProps) {
  const showWordmark = wordmark && !markOnly;
  return (
    <span
      className={`logo ${className}`.trim()}
      role="img"
      aria-label="Terressamation"
      style={{ gap: Math.max(8, Math.round(size * 0.3)) }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        focusable="false"
        style={{ flex: 'none' }}
      >
        <rect width="64" height="64" rx="17" fill="#181914" />
        <rect x="13" y="13" width="17" height="17" rx="5" fill="#d6fb5a" />
        <rect x="34" y="13" width="17" height="17" rx="5" fill="#fbf8f1" />
        <rect x="13" y="34" width="17" height="17" rx="5" fill="#fbf8f1" />
        <path
          d="M42.5 34v17M34 42.5h17"
          stroke="#d6fb5a"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
      </svg>
      {showWordmark && (
        <span
          className="logo-word"
          aria-hidden="true"
          style={{ fontSize: Math.round(size * 0.66) }}
        >
          Terressamation
        </span>
      )}
    </span>
  );
}

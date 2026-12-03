export function Wordmark({ size = 28, onLight = false }: { size?: number; onLight?: boolean }) {
  return (
    <span className={onLight ? "wordmark on-light" : "wordmark"} style={{ fontSize: size }}>
      Agentic<span className="os">OS</span>
    </span>
  );
}

export function Isotipo({ size = 64 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect x="1" y="1" width="62" height="62" rx="16" fill="#111817" stroke="#C3F7E6" strokeOpacity="0.16" />
      <circle cx="26" cy="32" r="10" fill="none" stroke="#2EF59B" strokeWidth="2.25" />
      <path d="M36 32H46" stroke="#2EF59B" strokeWidth="2.25" strokeLinecap="round" />
      <circle cx="48" cy="32" r="3.2" fill="#2EF59B" />
    </svg>
  );
}

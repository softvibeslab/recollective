type Props = { className?: string };

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function IconHome({ className = "icon" }: Props) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" {...stroke} />
    </svg>
  );
}

export function IconPodcast({ className = "icon" }: Props) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 14a3 3 0 0 0 3-3V7a3 3 0 0 0-6 0v4a3 3 0 0 0 3 3z" {...stroke} />
      <path d="M6.5 11a5.5 5.5 0 0 0 11 0" {...stroke} />
      <path d="M12 16.5V20" {...stroke} />
    </svg>
  );
}

export function IconLive({ className = "icon" }: Props) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="2.25" {...stroke} />
      <path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6" {...stroke} />
      <path d="M15.8 8.2a5.4 5.4 0 0 1 0 7.6" {...stroke} />
      <path d="M5.6 5.6a9 9 0 0 0 0 12.8" {...stroke} />
      <path d="M18.4 5.6a9 9 0 0 1 0 12.8" {...stroke} />
    </svg>
  );
}

export function IconProfile({ className = "icon" }: Props) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="3.25" {...stroke} />
      <path d="M5.5 19.2a6.5 6.5 0 0 1 13 0" {...stroke} />
    </svg>
  );
}

export function IconBell({ className = "icon" }: Props) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2H4.5z" {...stroke} />
      <path d="M10 19a2 2 0 0 0 4 0" {...stroke} />
    </svg>
  );
}

export function IconPlay({ className = "icon" }: Props) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 7.5v9l8-4.5z" {...stroke} />
    </svg>
  );
}

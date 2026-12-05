/** Agentflare mark: an orange tile with a white gateway. */
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect x="2" y="2" width="28" height="28" rx="6" className="fill-brand" />
      <path d="M9 25V11h14v14" fill="none" stroke="#fff" strokeWidth="3" />
      <path d="M6.5 9h19" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export default function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="BrainLoop logo" className="shrink-0">
      <rect width="64" height="64" rx="14" fill="#0e2233" />
      <rect x="1.5" y="1.5" width="61" height="61" rx="13" fill="none" stroke="#22b8cf" strokeWidth="3" />
      <path d="M10 36 H22 L26 24 L31 44 L35 32 H46" fill="none" stroke="#22b8cf" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="10" cy="36" r="3.2" fill="#7dd3e8" />
      <circle cx="54" cy="36" r="3.2" fill="#7dd3e8" />
      <path d="M46 36 a10 10 0 0 1 -10 -10" fill="none" stroke="#2dd4bf" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

export function BrandMark() {
  return (
    <svg className="brand-mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="1" y="1" width="12" height="12" rx="4" fill="var(--color-language-1)" />
      <rect x="15" y="1" width="12" height="12" rx="4" fill="var(--color-language-2)" />
      <rect x="1" y="15" width="12" height="12" rx="4" fill="var(--color-language-3)" />
      <rect
        x="16"
        y="16"
        width="10"
        height="10"
        rx="3"
        fill="none"
        stroke="var(--color-language-4)"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
    </svg>
  );
}

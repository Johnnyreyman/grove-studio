export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg class="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="currentColor" />
      <path d="M32 46 V28" stroke="#f4efe6" stroke-width="3.2" stroke-linecap="round" />
      <path d="M32 30 C26 30 22 24 22 18" stroke="#f4efe6" stroke-width="3.2" fill="none" stroke-linecap="round" />
      <path d="M32 34 C39 34 44 27 44 20" stroke="#f4efe6" stroke-width="3.2" fill="none" stroke-linecap="round" />
      <path d="M18 48 H34" stroke="#e0b07a" stroke-width="3.2" stroke-linecap="round" />
    </svg>
  );
}

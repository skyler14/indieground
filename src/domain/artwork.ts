export const createArtwork = (title: string, toneA: string, toneB: string) => {
  const initials = title
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 720">
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${toneA}" />
          <stop offset="100%" stop-color="${toneB}" />
        </linearGradient>
      </defs>
      <rect width="720" height="720" rx="48" fill="#161311" />
      <circle cx="160" cy="140" r="180" fill="${toneA}" opacity="0.35" />
      <circle cx="560" cy="560" r="220" fill="${toneB}" opacity="0.36" />
      <rect x="70" y="70" width="580" height="580" rx="40" fill="url(#g)" opacity="0.85" />
      <path d="M166 552c78-108 177-162 296-162 44 0 85 7 122 21" stroke="#fff7ea" stroke-width="18" stroke-linecap="round" opacity="0.75" fill="none" />
      <text x="86" y="136" fill="#fff7ea" font-family="Avenir Next, SF Pro Display, sans-serif" font-size="44" font-weight="700">${title}</text>
      <text x="86" y="614" fill="#fff7ea" font-family="Avenir Next, SF Pro Display, sans-serif" font-size="170" font-weight="800" opacity="0.9">${initials}</text>
    </svg>
  `;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
};

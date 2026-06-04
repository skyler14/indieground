export const appTheme = {
  colors: {
    background: "#141312",
    backgroundElevated: "#1b1917",
    backgroundPanel: "#231f1d",
    backgroundWash: "#2f2721",
    foreground: "#f5efe4",
    muted: "#c2b8ab",
    border: "rgba(255, 241, 220, 0.12)",
    accent: "#f2c063",
    accentStrong: "#d97137",
    accentCool: "#2a755f",
    accentCoolSoft: "rgba(42, 117, 95, 0.2)",
    danger: "#d86053",
    glass: "rgba(255, 248, 235, 0.08)",
    glassStrong: "rgba(255, 248, 235, 0.14)",
    shadow: "rgba(6, 5, 4, 0.46)",
  },
  text: {
    primary: "#f5efe4",
    secondary: "#d7cdbf",
    muted: "#c2b8ab",
    subdued: "rgba(245, 239, 228, 0.72)",
    soft: "rgba(245, 239, 228, 0.54)",
    inverse: "#141312",
  },
  surfaces: {
    shell: "rgba(20, 19, 18, 0.94)",
    panel: "rgba(31, 28, 26, 0.92)",
    panelStrong: "rgba(25, 23, 21, 0.97)",
    glass: "rgba(255, 248, 235, 0.08)",
    glassStrong: "rgba(255, 248, 235, 0.14)",
    interactive: "rgba(255, 248, 235, 0.08)",
    interactiveHover: "rgba(255, 248, 235, 0.12)",
    interactiveActive: "rgba(255, 248, 235, 0.18)",
    chrome: "rgba(17, 16, 15, 0.92)",
    chromeStrong: "rgba(13, 12, 11, 0.98)",
    overlay: "rgba(10, 10, 9, 0.66)",
    overlayStrong: "rgba(10, 10, 9, 0.84)",
  },
  controls: {
    iconFg: "#f5efe4",
    iconFgMuted: "rgba(245, 239, 228, 0.82)",
    iconBg: "rgba(255, 248, 235, 0.1)",
    iconBgHover: "rgba(255, 248, 235, 0.16)",
    iconBgActive: "rgba(255, 248, 235, 0.2)",
    iconBgStrong: "rgba(255, 248, 235, 0.18)",
    iconBorder: "rgba(255, 248, 235, 0.22)",
    iconBorderStrong: "rgba(255, 248, 235, 0.34)",
    focusRing: "rgba(242, 192, 99, 0.42)",
  },
  gradients: {
    shell:
      "radial-gradient(circle at 20% 10%, rgba(242, 192, 99, 0.18), transparent 30%), radial-gradient(circle at 80% 12%, rgba(42, 117, 95, 0.22), transparent 28%), linear-gradient(180deg, rgba(20, 19, 18, 0.96) 0%, rgba(20, 19, 18, 1) 100%)",
    hero:
      "linear-gradient(135deg, rgba(242, 192, 99, 0.82) 0%, rgba(217, 113, 55, 0.84) 32%, rgba(42, 117, 95, 0.76) 100%)",
    player:
      "linear-gradient(180deg, rgba(24, 21, 19, 0.66) 0%, rgba(17, 16, 15, 0.96) 100%)",
    sheet:
      "linear-gradient(180deg, rgba(25, 23, 21, 0.98), rgba(15, 14, 13, 0.98))",
    glass:
      "linear-gradient(180deg, rgba(255, 248, 235, 0.12), rgba(255, 248, 235, 0.05))",
  },
  radius: {
    lg: "24px",
    xl: "32px",
    pill: "999px",
  },
  blur: {
    soft: "18px",
    strong: "32px",
    player: "48px",
  },
  shadows: {
    panel: "0 24px 72px rgba(6, 5, 4, 0.36)",
    player: "0 -18px 48px rgba(6, 5, 4, 0.44)",
  },
};

export const buildThemeVariables = () => {
  const flatten: Record<string, string> = {};

  for (const [groupName, group] of Object.entries(appTheme)) {
    for (const [tokenName, tokenValue] of Object.entries(group)) {
      flatten[`--theme-${groupName}-${tokenName}`] = tokenValue;
    }
  }

  return flatten;
};

export const buildThemeCss = () => {
  const variables = buildThemeVariables();

  return `:root {${Object.entries(variables)
    .map(([name, value]) => `${name}: ${value};`)
    .join("")}}`;
};

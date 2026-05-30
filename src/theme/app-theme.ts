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
  gradients: {
    shell:
      "radial-gradient(circle at 20% 10%, rgba(242, 192, 99, 0.18), transparent 30%), radial-gradient(circle at 80% 12%, rgba(42, 117, 95, 0.22), transparent 28%), linear-gradient(180deg, rgba(20, 19, 18, 0.96) 0%, rgba(20, 19, 18, 1) 100%)",
    hero:
      "linear-gradient(135deg, rgba(242, 192, 99, 0.82) 0%, rgba(217, 113, 55, 0.84) 32%, rgba(42, 117, 95, 0.76) 100%)",
    player:
      "linear-gradient(180deg, rgba(24, 21, 19, 0.66) 0%, rgba(17, 16, 15, 0.96) 100%)",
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

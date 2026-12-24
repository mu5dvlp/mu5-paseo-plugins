// Paseo デスクトップアプリ（/Applications/Paseo.app）の Web バンドル
// Contents/Resources/app-dist/_expo/static/js/web/index-*.js にある既定の "dark" / "light" テーマの値。
// border はアプリ内で deriveBorderLadder（surface0 に対するコントラスト比 dark 1.09 / light 1.12 の半透明色）
// により実行時に作られるので、同じ式で計算した結果を書いている。
const fontSize = { sm: 12, base: 14, lg: 16, xl: 18, "2xl": 20, "3xl": 22, "4xl": 26, content: 15, code: 12 };

export const THEMES = {
  dark: {
    colors: {
      surface0: "#181B1A",
      surface1: "#1E2120",
      surface2: "#272A29",
      border: "rgba(250, 250, 250, 0.035)",
      foreground: "#fafafa",
      foregroundMuted: "#A1A5A4",
      accent: "#20744A",
      accentForeground: "#ffffff",
      statusSuccess: "#6cb17b",
      statusWarning: "#c09664",
      statusDanger: "#d8847b",
    },
    fontSize,
  },
  light: {
    colors: {
      surface0: "#ffffff",
      surface1: "#fafafa",
      surface2: "#f4f4f5",
      border: "rgba(26, 26, 30, 0.063)",
      foreground: "#1a1a1e",
      foregroundMuted: "#71717a",
      accent: "#20744A",
      accentForeground: "#ffffff",
      statusSuccess: "#3e704a",
      statusWarning: "#7b5d39",
      statusDanger: "#9d433b",
    },
    fontSize,
  },
};

// チャット列の幅。gutter と contentMaxWidth もアプリのバンドルの値。
export const WIDTHS = {
  desktop: { width: 1150, gutter: 16, compact: false },
  phone: { width: 390, gutter: 12, compact: true },
};
export const CONTENT_MAX_WIDTH = 820;

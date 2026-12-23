import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type ThemeMode = "light" | "dark";
export type WallpaperAtmosphere = "tahoe" | "mist" | "aurora";

interface ThemeContextValue {
  theme: ThemeMode;
  atmosphere: WallpaperAtmosphere;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  setAtmosphere: (atm: WallpaperAtmosphere) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem("gs_theme");
    if (saved === "dark" || saved === "light") return saved;
    return "light";
  });

  const [atmosphere, setAtmosphereState] = useState<WallpaperAtmosphere>(() => {
    const saved = localStorage.getItem("gs_atmosphere");
    if (saved === "tahoe" || saved === "mist" || saved === "aurora") return saved;
    return "tahoe";
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
    localStorage.setItem("gs_theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute("data-atmosphere", atmosphere);
    localStorage.setItem("gs_atmosphere", atmosphere);
  }, [atmosphere]);

  const toggleTheme = useCallback(() => {
    setThemeState((t) => (t === "light" ? "dark" : "light"));
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        atmosphere,
        toggleTheme,
        setTheme: setThemeState,
        setAtmosphere: setAtmosphereState,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}

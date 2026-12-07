"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (next: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  toggleTheme: () => {},
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");

  useEffect(() => {
    // Capture UTM tracking params once per session
    try {
      const params = new URLSearchParams(window.location.search);
      const utmKeys = [
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
      ];
      const captured: Record<string, string> = {};
      for (const k of utmKeys) {
        const val = params.get(k);
        if (val) captured[k] = val;
      }
      if (Object.keys(captured).length > 0) {
        window.sessionStorage.setItem(
          "payeven_utm",
          JSON.stringify({ ...captured, landingPath: window.location.pathname })
        );
      }
    } catch {
      // Ignore storage access errors
    }

    // Initialize theme from localStorage (defaults to dark Agentix Liquid Glass)
    try {
      const saved = window.localStorage.getItem("payeven_theme") as Theme | null;
      const resolved: Theme =
        saved === "dark" || saved === "light" ? saved : "dark";
      setThemeState(resolved);
      document.documentElement.classList.toggle("dark", resolved === "dark");
    } catch {
      document.documentElement.classList.add("dark");
    }
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    try {
      window.localStorage.setItem("payeven_theme", next);
    } catch {
      // Ignore
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        window.localStorage.setItem("payeven_theme", next);
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

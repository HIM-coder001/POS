/* eslint-disable react-refresh/only-export-components */

import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';

/** Canonical Duka palette — single source of truth for default brand styling. */
export const DUKA_PALETTE = {
  primary: '#006B4F',
  primaryDark: '#004D38',
  tint: '#E6F2EE',
  accent: '#F5B301',
  ink: '#101828',
  white: '#FFFFFF',
  border: '#E2E8F0',
};

// ── Colour math helpers ───────────────────────────────────────────────────────

/** Parse a #rrggbb or #rgb hex string to [r, g, b] 0-255 */
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/** Convert [r,g,b] to #rrggbb */
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** Lighten / darken a hex colour by a ratio (positive = lighter, negative = darker) */
function adjustLightness(hex, ratio) {
  const [r, g, b] = hexToRgb(hex);
  if (ratio > 0) {
    // blend toward white
    return rgbToHex(r + (255 - r) * ratio, g + (255 - g) * ratio, b + (255 - b) * ratio);
  } else {
    // blend toward black
    const f = 1 + ratio;
    return rgbToHex(r * f, g * f, b * f);
  }
}

function safeReadJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function normalizeHex(hex, fallback = DUKA_PALETTE.primary) {
  if (typeof hex !== 'string') return fallback;
  const value = hex.trim();
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : fallback;
}

/** Derive brand tokens for all authenticated application screens. */
export function getBrandThemeStyle(brandColor) {
  const [r, g, b] = hexToRgb(brandColor);
  const linear = [r, g, b].map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const isDefaultBrand = brandColor.toLowerCase() === DUKA_PALETTE.primary.toLowerCase();

  const vars = {
    '--color-primary': brandColor,
    '--color-primary-rgb': `${r}, ${g}, ${b}`,
    '--color-on-primary': luminance > 0.45 ? DUKA_PALETTE.ink : '#ffffff',
  };
  const primaryContainer = isDefaultBrand
    ? DUKA_PALETTE.primaryDark
    : adjustLightness(brandColor, -0.25);
  const onPrimaryContainer = adjustLightness(brandColor, 0.65);
  const [pcr, pcg, pcb] = hexToRgb(primaryContainer);
  const [opcr, opcg, opcb] = hexToRgb(onPrimaryContainer);
  vars['--color-primary-container'] = primaryContainer;
  vars['--color-primary-container-rgb'] = `${pcr}, ${pcg}, ${pcb}`;
  vars['--color-primary-dark'] = primaryContainer;
  vars['--color-on-primary-container'] = onPrimaryContainer;
  vars['--color-on-primary-container-rgb'] = `${opcr}, ${opcg}, ${opcb}`;
  vars['--color-primary-fixed'] = adjustLightness(brandColor, 0.80);
  vars['--color-primary-fixed-dim'] = adjustLightness(brandColor, 0.55);
  vars['--color-inverse-primary'] = adjustLightness(brandColor, 0.55);
  vars['--color-surface-tint'] = brandColor;

  // Glow / ring colours derived from primary
  vars['--color-glow-primary'] = `rgba(${r}, ${g}, ${b}, 0.12)`;
  vars['--color-primary-hover-bg'] = `rgba(${r}, ${g}, ${b}, 0.07)`;
  vars['--color-primary-active-bg'] = `rgba(${r}, ${g}, ${b}, 0.08)`;
  vars['--color-primary-20'] = `rgba(${r}, ${g}, ${b}, 0.20)`;
  return vars;
}

// ── Utility ───────────────────────────────────────────────────────────────────

/**
 * Resolve a hex colour to its preset name, or 'Custom' if no match.
 * Comparison is case-insensitive.
 */
export function resolveColorName(hex, presets) {
  if (!hex) return 'Custom';
  const normalized = hex.toLowerCase();
  const match = presets.find(p => p.hex.toLowerCase() === normalized);
  return match ? match.name : 'Custom';
}

// ── Preset palette ────────────────────────────────────────────────────────────
export const COLOR_PRESETS = [
  { name: 'Duka Green',    hex: '#006B4F', group: 'Greens'  },
  { name: 'Emerald Green', hex: '#16A34A', group: 'Greens'  },
  { name: 'Deep Emerald',  hex: '#15803D', group: 'Greens'  },
  { name: 'Navy Blue',     hex: '#0F172A', group: 'Blues'   },
  { name: 'Royal Blue',    hex: '#1e40af', group: 'Blues'   },
  { name: 'Sky Blue',      hex: '#0284c7', group: 'Blues'   },
  { name: 'Teal',          hex: '#0f766e', group: 'Greens'  },
  { name: 'Forest',        hex: '#166534', group: 'Greens'  },
  { name: 'Violet',        hex: '#6d28d9', group: 'Purples' },
  { name: 'Purple',        hex: '#7e22ce', group: 'Purples' },
  { name: 'Fuchsia',       hex: '#a21caf', group: 'Purples' },
  { name: 'Rose',          hex: '#be123c', group: 'Reds'    },
  { name: 'Orange',        hex: '#c2410c', group: 'Reds'    },
  { name: 'Amber',         hex: '#b45309', group: 'Ambers'  },
  { name: 'Slate',         hex: '#334155', group: 'Neutrals'},
  { name: 'Zinc',          hex: '#3f3f46', group: 'Neutrals'},
  { name: 'Stone',         hex: '#57534e', group: 'Neutrals'},
];

// ── Context ───────────────────────────────────────────────────────────────────
const ThemeContext = createContext(null);

const STORAGE_KEY = 'duka_brand_color';
const MODE_STORAGE_KEY = 'duka_theme_mode';

export const ThemeProvider = ({ children }) => {
  const [brandColor, setBrandColor] = useState(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    const previousDefault = stored?.toLowerCase() === '#16a34a' || stored?.toLowerCase() === '#00236f';
    return previousDefault ? '#006B4F' : normalizeHex(stored);
  });
  const [brandColorName, setBrandColorName] = useState('Duka Green');
  const [mode, setMode] = useState(() => localStorage.getItem(MODE_STORAGE_KEY) || 'light');

  // Keep theme tokens on the document root so every authenticated page and shared
  // component receives the branding color selected in Settings.
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, brandColor);
    Object.assign(document.documentElement.style, getBrandThemeStyle(brandColor));
  }, [brandColor]);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  }, [mode]);

  const toggleMode = useCallback(() => {
    setMode(current => current === 'dark' ? 'light' : 'dark');
  }, []);

  // Load persisted color from settings API on startup — only if authenticated
  useEffect(() => {
    const user = safeReadJson('duka_user');
    if (!user?.token) return; // not logged in — skip, use localStorage default
    api.get('/settings')
      .then(({ data }) => {
        if (data?.brandColor) {
          setBrandColor(normalizeHex(data.brandColor));
          setBrandColorName(data.brandColorName || '');
        }
      })
      .catch(() => {/* silently ignore */});
  }, []);

  const setThemeColor = useCallback((hex, name = '') => {
    setBrandColor(normalizeHex(hex));
    setBrandColorName(name || hex);
  }, []);

  return (
    <ThemeContext.Provider value={{ brandColor, brandColorName, setThemeColor, COLOR_PRESETS, mode, toggleMode }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be inside ThemeProvider');
  return ctx;
};

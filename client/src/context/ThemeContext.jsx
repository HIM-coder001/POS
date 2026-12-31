/* eslint-disable react-refresh/only-export-components */

import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../services/api';

/** Canonical Duka palette — single source of truth for default brand styling. */
export const DUKA_PALETTE = {
  primary: '#087F5B',
  primaryDark: '#065F46',
  tint: '#D1FAE5',
  softEmerald: '#ECFDF5',
  accent: '#D97706',
  ink: '#1F2937',
  muted: '#6B7280',
  white: '#FFFFFF',
  border: '#E5E7EB',
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  info: '#2563EB',
};

const LEGACY_DEFAULT_COLORS = new Set(['#006b4f', '#00236f']);
const LEGACY_DEFAULT_NAMES = new Set(['duka green']);

/** Normalize stored/legacy default brand hexes onto the official emerald primary. */
export function normalizeBrand(hex, name = '') {
  if (!hex) return DUKA_PALETTE.primary;
  const value = normalizeHex(hex, DUKA_PALETTE.primary);
  const lower = value.toLowerCase();
  if (LEGACY_DEFAULT_COLORS.has(lower)) return DUKA_PALETTE.primary;
  // #16A34A is both a legacy default and the Emerald Green preset; only migrate
  // it when it still carries the legacy default name.
  if (lower === '#16a34a' && LEGACY_DEFAULT_NAMES.has(String(name).trim().toLowerCase())) {
    return DUKA_PALETTE.primary;
  }
  return value;
}

export function normalizeBrandName(name) {
  if (!name) return '';
  const trimmed = String(name).trim();
  return LEGACY_DEFAULT_NAMES.has(trimmed.toLowerCase()) ? 'Duka Emerald' : trimmed;
}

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

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function toRgbTriplet(hex) {
  return hexToRgb(hex).join(' ');
}

/** Blend a brand colour toward white until it is readable on dark surfaces. */
function ensureDarkPrimary(hex) {
  if (relativeLuminance(hex) >= 0.30) return hex;
  for (let ratio = 0.1; ratio <= 0.95; ratio += 0.05) {
    const candidate = adjustLightness(hex, ratio);
    if (relativeLuminance(candidate) >= 0.30) return candidate;
  }
  return '#34D399';
}

/** Derive brand tokens for all authenticated application screens. */
export function getBrandThemeStyle(brandColor, mode = 'light') {
  const isDark = mode === 'dark';
  const isDefaultBrand = brandColor.toLowerCase() === DUKA_PALETTE.primary.toLowerCase();
  const primary = isDark
    ? (isDefaultBrand ? '#34D399' : ensureDarkPrimary(brandColor))
    : brandColor;
  const [r, g, b] = hexToRgb(primary);
  const luminance = relativeLuminance(primary);

  const primaryContainer = isDark
    ? (isDefaultBrand ? '#0E3B2D' : adjustLightness(primary, -0.68))
    : isDefaultBrand ? DUKA_PALETTE.primaryDark : adjustLightness(brandColor, -0.25);
  const primaryDark = isDark ? adjustLightness(primary, -0.12) : primaryContainer;
  const onPrimaryContainer = isDark
    ? (isDefaultBrand ? '#A7F3D0' : adjustLightness(primary, 0.65))
    : adjustLightness(brandColor, 0.65);
  const tint = isDefaultBrand
    ? (isDark ? '#0E3A2B' : DUKA_PALETTE.tint)
    : (isDark ? adjustLightness(primary, -0.72) : adjustLightness(brandColor, 0.86));
  const softEmerald = isDefaultBrand
    ? (isDark ? '#0A2A20' : DUKA_PALETTE.softEmerald)
    : (isDark ? adjustLightness(primary, -0.86) : adjustLightness(brandColor, 0.94));

  const vars = {
    '--color-primary': primary,
    '--color-primary-rgb': `${r} ${g} ${b}`,
    '--color-on-primary': luminance > (isDark ? 0.25 : 0.45) ? DUKA_PALETTE.ink : '#ffffff',
  };
  vars['--color-primary-container'] = primaryContainer;
  vars['--color-primary-container-rgb'] = toRgbTriplet(primaryContainer);
  vars['--color-primary-dark'] = primaryDark;
  vars['--color-primary-dark-rgb'] = toRgbTriplet(primaryDark);
  vars['--color-on-primary-container'] = onPrimaryContainer;
  vars['--color-on-primary-container-rgb'] = toRgbTriplet(onPrimaryContainer);
  vars['--color-tint'] = tint;
  vars['--color-tint-rgb'] = toRgbTriplet(tint);
  vars['--color-soft-emerald'] = softEmerald;
  vars['--color-soft-emerald-rgb'] = toRgbTriplet(softEmerald);
  vars['--color-primary-fixed'] = adjustLightness(primary, 0.80);
  vars['--color-primary-fixed-dim'] = adjustLightness(primary, 0.55);
  vars['--color-inverse-primary'] = adjustLightness(primary, 0.55);
  vars['--color-surface-tint'] = primary;

  // Glow / ring colours derived from primary
  vars['--color-glow-primary'] = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.22 : 0.12})`;
  vars['--color-primary-hover-bg'] = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.12 : 0.07})`;
  vars['--color-primary-active-bg'] = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.16 : 0.08})`;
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
  { name: 'Duka Emerald',  hex: '#087F5B', group: 'Greens'  },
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

const PUBLIC_ROUTES = ['/', '/login', '/register', '/onboarding'];

export const ThemeProvider = ({ children }) => {
  const { pathname } = useLocation();
  const isPublicRoute = PUBLIC_ROUTES.includes(pathname) || pathname.startsWith('/reset-password');
  const [brandColor, setBrandColor] = useState(() => normalizeBrand(localStorage.getItem(STORAGE_KEY)));
  const [brandColorName, setBrandColorName] = useState('Duka Emerald');
  const [mode, setMode] = useState(() => localStorage.getItem(MODE_STORAGE_KEY) || 'light');
  const resolvedMode = isPublicRoute ? 'light' : mode;
  const effectiveBrandColor = isPublicRoute ? DUKA_PALETTE.primary : brandColor;

  // Keep theme tokens on the document root. Custom branding only applies to the
  // authenticated app (dashboard/sidebar pages); landing, auth and setup screens
  // always use the default Duka light palette for reliable contrast.
  useEffect(() => {
    const rootStyle = document.documentElement.style;
    for (const [property, value] of Object.entries(getBrandThemeStyle(effectiveBrandColor, resolvedMode))) {
      rootStyle.setProperty(property, value);
    }
  }, [effectiveBrandColor, resolvedMode]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, brandColor);
  }, [brandColor]);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedMode;
  }, [resolvedMode]);

  useEffect(() => {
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
          setBrandColor(normalizeBrand(data.brandColor, data.brandColorName));
          setBrandColorName(normalizeBrandName(data.brandColorName) || 'Duka Emerald');
        }
      })
      .catch(() => {/* silently ignore */});
  }, []);

  const setThemeColor = useCallback((hex, name = '') => {
    setBrandColor(normalizeHex(hex));
    setBrandColorName(name || hex);
  }, []);

  return (
    <ThemeContext.Provider value={{ brandColor, brandColorName, setThemeColor, COLOR_PRESETS, mode: resolvedMode, toggleMode }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be inside ThemeProvider');
  return ctx;
};

/**
 * Property 10: Color name resolution is case-insensitive for preset matches
 * Validates: Requirements 5.3, 5.6
 *
 * Property 11: Color name resolves to "Custom" for any non-preset hex
 * Validates: Requirements 5.5, 5.7
 */
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from 'vitest';
import * as fc from 'fast-check';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import api from '../services/api';
import {
  resolveColorName,
  COLOR_PRESETS,
  ThemeProvider,
  normalizeBrand,
  useTheme,
} from '../context/ThemeContext';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
  },
}));

// ---------------------------------------------------------------------------
// Property 10: Case-insensitive preset matching
// ---------------------------------------------------------------------------

describe('Property 10: Color name resolution is case-insensitive for preset matches', () => {
  it('returns preset name for exact lowercase hex match', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...COLOR_PRESETS),
        (preset) => {
          return resolveColorName(preset.hex.toLowerCase(), COLOR_PRESETS) === preset.name;
        }
      )
    );
  });

  it('returns preset name for uppercase hex match', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...COLOR_PRESETS),
        (preset) => {
          return resolveColorName(preset.hex.toUpperCase(), COLOR_PRESETS) === preset.name;
        }
      )
    );
  });

  it('returns preset name for mixed-case hex match', () => {
    // Generate a mixed-case variant: uppercase first half, lowercase second half
    fc.assert(
      fc.property(
        fc.constantFrom(...COLOR_PRESETS),
        fc.boolean(), // flip whether to upper or lower each char
        (preset, flipFirst) => {
          const raw = preset.hex.replace('#', '');
          const mixed = raw
            .split('')
            .map((ch, i) => (i % 2 === 0) === flipFirst ? ch.toUpperCase() : ch.toLowerCase())
            .join('');
          const hexVariant = '#' + mixed;
          return resolveColorName(hexVariant, COLOR_PRESETS) === preset.name;
        }
      )
    );
  });

  it('returns "Custom" for empty / falsy hex', () => {
    expect(resolveColorName('', COLOR_PRESETS)).toBe('Custom');
    expect(resolveColorName(null, COLOR_PRESETS)).toBe('Custom');
    expect(resolveColorName(undefined, COLOR_PRESETS)).toBe('Custom');
  });
});

// ---------------------------------------------------------------------------
// Property 11: Non-preset hex resolves to "Custom"
// ---------------------------------------------------------------------------

describe('Property 11: Color name resolves to "Custom" for any non-preset hex', () => {
  /** Set of all preset hex values normalized to lowercase (without #) */
  const presetHexSet = new Set(COLOR_PRESETS.map((p) => p.hex.toLowerCase()));

  it('returns "Custom" for any hex string not in COLOR_PRESETS', () => {
    // Generate a 6-digit hex number and format as #rrggbb
    const hexArb = fc.nat({ max: 0xffffff }).map((n) => '#' + n.toString(16).padStart(6, '0'));
    fc.assert(
      fc.property(
        hexArb.filter((h) => !presetHexSet.has(h.toLowerCase())),
        (hex) => {
          return resolveColorName(hex, COLOR_PRESETS) === 'Custom';
        }
      )
    );
  });

  it('returns "Custom" for non-preset uppercase hex that does not match any preset', () => {
    const hexArb = fc.nat({ max: 0xffffff }).map((n) => '#' + n.toString(16).padStart(6, '0').toUpperCase());
    fc.assert(
      fc.property(
        hexArb.filter((h) => !presetHexSet.has(h.toLowerCase())),
        (hex) => {
          return resolveColorName(hex, COLOR_PRESETS) === 'Custom';
        }
      )
    );
  });
});

function ThemeProbe() {
  const { setThemeColor } = useTheme();
  return <button onClick={() => setThemeColor('#0F172A', 'Navy Blue')}>Apply navy</button>;
}

function ThemeStateProbe() {
  const { brandColor, brandColorName } = useTheme();
  return <span data-testid="theme-state">{brandColor}|{brandColorName}</span>;
}

describe('normalizeBrand', () => {
  it('preserves the Emerald Green preset hex', () => {
    expect(normalizeBrand('#16A34A')).toBe('#16A34A');
    expect(normalizeBrand('#16A34A', 'Emerald Green')).toBe('#16A34A');
  });

  it('migrates legacy defaults onto Duka Emerald', () => {
    expect(normalizeBrand('#006B4F')).toBe('#087F5B');
    expect(normalizeBrand('#00236F')).toBe('#087F5B');
    expect(normalizeBrand('#16A34A', 'Duka Green')).toBe('#087F5B');
  });
});

describe('ThemeProvider root tokens', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.clearAllMocks();
    delete document.documentElement.dataset.theme;
    document.documentElement.style.cssText = '';
  });

  it('hydrates a saved Emerald Green preset from the settings API', async () => {
    localStorage.setItem('duka_user', JSON.stringify({ token: 'test-token' }));
    api.get.mockResolvedValueOnce({
      data: { brandColor: '#16A34A', brandColorName: 'Emerald Green' },
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <ThemeProvider>
          <ThemeStateProbe />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('theme-state').textContent).toBe('#16A34A|Emerald Green');
      expect(document.documentElement.style.getPropertyValue('--color-primary')).toBe('#16A34A');
    });
  });

  it('keeps a selected brand colour in localStorage across remounts', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Apply navy' }));
    await waitFor(() => {
      expect(localStorage.getItem('duka_brand_color')).toBe('#0F172A');
    });
    expect(document.documentElement.style.getPropertyValue('--color-primary')).toBe('#0F172A');
    unmount();

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </MemoryRouter>
    );
    expect(document.documentElement.style.getPropertyValue('--color-primary')).toBe('#0F172A');
  });

  it('applies default Duka tokens on public pages even when a custom brand is stored', () => {
    localStorage.setItem('duka_brand_color', '#0F172A');
    localStorage.setItem('duka_theme_mode', 'dark');

    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </MemoryRouter>
    );

    const rootStyle = document.documentElement.style;
    expect(rootStyle.getPropertyValue('--color-primary')).toBe('#087F5B');
    expect(rootStyle.getPropertyValue('--color-tint')).toBe('#D1FAE5');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('duka_brand_color')).toBe('#0F172A');
  });

  it('writes brand tokens to the document root and updates derived tokens', () => {
    localStorage.clear();
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </MemoryRouter>
    );

    const rootStyle = document.documentElement.style;
    expect(rootStyle.getPropertyValue('--color-primary')).toBe('#087F5B');
    expect(rootStyle.getPropertyValue('--color-tint')).toBe('#D1FAE5');
    expect(rootStyle.getPropertyValue('--color-soft-emerald')).toBe('#ECFDF5');

    fireEvent.click(screen.getByRole('button', { name: 'Apply navy' }));

    expect(rootStyle.getPropertyValue('--color-primary')).toBe('#0F172A');
    expect(rootStyle.getPropertyValue('--color-tint')).not.toBe('#D1FAE5');
    expect(rootStyle.getPropertyValue('--color-tint')).toMatch(/^#[0-9a-f]{6}$/i);
    expect(rootStyle.getPropertyValue('--color-soft-emerald')).not.toBe('#ECFDF5');
    expect(rootStyle.getPropertyValue('--color-on-primary')).toBe('#ffffff');
  });
});

import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { contrast, MEDIA_COLORS, THEMES } from '../../web/lib/themes.ts';
import { ACCENTS } from '../../web/lib/appearance.ts';

test('theme text remains readable on every neutral surface in both modes', () => {
  for (const theme of THEMES) {
    for (const mode of ['dark', 'light'] as const) {
      for (const surface of ['bg', 'raised', 'surface'] as const) {
        for (const text of ['ink', 'ink2', 'ink3'] as const) {
          assert(contrast(theme[mode][text], theme[mode][surface]) >= 4.5,
            `${theme.name} ${mode}: ${text} on ${surface} must meet WCAG AA`);
        }
      }
    }
  }
});

test('links, warnings and accent presets stay readable on every neutral surface', () => {
  for (const theme of THEMES) {
    for (const mode of ['dark', 'light'] as const) {
      const colors: [string, string][] = [
        ['accent', theme[mode].accent],
        ['ok', theme[mode].ok],
        ['warn', theme[mode].warn],
        ['crit', theme[mode].crit],
        ...ACCENTS.map((a): [string, string] => [`${a.name} accent`, a[mode]]),
      ];
      for (const surface of ['bg', 'raised', 'surface'] as const) {
        for (const [name, color] of colors) {
          assert(contrast(color, theme[mode][surface]) >= 4.5, `${theme.name} ${mode}: ${name} on ${surface} must meet WCAG AA`);
        }
      }
    }
  }
});

test('a playback bar shows on every card and is never the color of trouble', () => {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const theme of THEMES) {
    for (const mode of ['dark', 'light'] as const) {
      for (const [name, colors] of [...Object.entries(MEDIA_COLORS).map(([n, c]): [string, string] => [n, c[mode]]), ['gray', theme[mode].ink2] as [string, string]]) {
        for (const surface of ['bg', 'raised', 'surface'] as const) {
          assert(contrast(colors, theme[mode][surface]) >= 3, `${theme.name} ${mode}: ${name} on ${surface} must reach 3 to 1`);
        }
        const [r, g, b] = rgb(colors);
        // Amber and red both have much more red than blue, and red in the lead.
        assert(!(r > g && r - b > 40), `${mode}: ${name} is close to a warning`);
      }
    }
  }
});

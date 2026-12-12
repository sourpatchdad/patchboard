# The Patchboard mark

The P is drawn on a 300 by 334 grid: an open bowl with one stroke of 68 all
the way round, and a blue stem 76 wide that meets the bowl on a slant and
ends in a foot slanted the other way.

| File | Use |
|---|---|
| `mark-dark.svg` | On a dark background: cream `#F1E2CC` and blue `#3B82F6`. |
| `mark-light.svg` | On a light background: ink `#20252D` and blue. |
| `mark-mono.svg` | E-ink and print: black, with the stem in gray. |
| `tile-dark.svg`, `tile-light.svg` | The mark on its square tile, as on a home screen. Vector: sharp at any size. |
| `tile-dark-1024.png`, `tile-light-1024.png` | The same tile as a picture, for a profile or avatar that will not take an SVG. |
| `social-preview.png` | 1280 by 640, for the repository's social preview and for links to patchboard.run. |
| `tab-dark.svg`, `tab-light.svg` | A browser tab. Drawn on a 16 pixel grid, so every edge lands on a pixel. Use it at 16 and 32 pixels only. |

The app's icons in `web/public` are made from the same paths by
`npm run icons` (`scripts/make-icons.mjs`). Change the mark there and here
together.

## Earlier marks

`archive/2026-12` holds the mark used up to version 1.30: the same P with a
wider stem and a square junction. The icon files of that time are in the
repository's history at the tag `v1.30.0`, under `web/public`.

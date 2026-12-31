# Calliope Brand Identity

**Calliope (칼리오페 / CALLIOPE)** is the collaborative knowledge editor product identity built on the Paraph engine with the LIG Defense & Aerospace visual system. Named after the eldest Greek Muse of epic poetry and eloquence, the mark pairs a **folded document ribbon forming a geometric `C`** with **paragraph lines** and a **precision pen nib** poised at the opening.

## Asset Inventory

| File | Variant | Intended Use |
|---|---|---|
| `calliope-mark.svg` | Color (Innovative Blue `#002F6D` + Action `#02348B`) | Light headers, light cards, documentation |
| `calliope-mark-inverse.svg` | Inverse (White `#FFFFFF` + Ice Blue `#8ABAFF`) | Dark headers, dark surfaces, navy banners |
| `calliope-mark-mono.svg` | Monochrome (`currentColor`) | Single-ink UI badges, print, watermarks |
| `calliope-app-icon.svg` | Tile (`#002F6D` rounded square + inverse mark) | Favicon source, PWA/launcher icon source |
| `calliope-lockup.svg` | Horizontal lockup (Mark + `CALLIOPE`) | Light surfaces |
| `calliope-lockup-inverse.svg` | Inverse horizontal lockup | Dark surfaces |
| `calliope-48.png`, `calliope-96.png` | Raster app icons | Desktop/UI notifications, legacy surfaces |
| `calliope-180.png` | Apple touch icon | iOS/macOS home screen |
| `calliope-192.png`, `calliope-512.png` | Web manifest icons | PWA install & splash |
| `favicon.ico` | Multi-size ICO (16×16, 32×32, 48×48) | Browser tab favicon (mirrored at `web/public/favicon.ico`) |

## Color Specification

| Role | HEX | Usage |
|---|---|---|
| Innovative Blue | `#002F6D` | Primary C-ribbon, paragraph lines, light wordmark, app icon background |
| Action Blue | `#02348B` | Folded corner facet, pen nib on light surfaces |
| Paper White | `#FFFFFF` | Inverse C-ribbon, paragraph lines, dark wordmark |
| Ice Blue Accent | `#8ABAFF` | Folded corner facet, pen nib on dark surfaces and app icon tile |
| Futuristic Gray | `#D0D3D4` | Structural borders and subtle separators (decorative only on light surfaces) |

## Minimum Size & Clear Space

- **Minimum size (mark only)**: `16 × 16 px` digital (`favicon.ico` / inline header icon).
- **Minimum size (horizontal lockup)**: `20 px` mark height (`~110 px` total width).
- **Clear space**: Maintain at least `0.25×` the mark height on all four sides of the mark or lockup. Keep navigation separators, badges, and sibling controls outside this clear-space zone.

## Typography

- **Wordmark**: `CALLIOPE` in **Montserrat Bold (700)**, uppercase, tracking `0.12em` (`letter-spacing: 0.12em`).
- **UI & Body**: **Pretendard** (400/500/600/700, SIL OFL 1.1) bundled locally under `web/public/fonts/`.

## Do's & Don'ts

- **Do** use `calliope-mark.svg` on light surfaces (`#FFFFFF`, `#F4F7FB`) and `calliope-mark-inverse.svg` on dark navy/slate surfaces (`#0D1729`, `#121F36`, `#002F6D`).
- **Do** preserve the original `32 × 32` aspect ratio and internal spacing.
- **Don't** apply drop shadows, neon glows, glossy gradients, or 3D bevels to the mark.
- **Don't** recolor the mark outside the approved LIG palette (`#002F6D`, `#02348B`, `#FFFFFF`, `#8ABAFF`, or single-ink `currentColor`).
- **Don't** rotate, stretch, or separate the pen nib from the C-ribbon.
- **Don't** merge the Calliope mark with the LIG Defense & Aerospace corporate signature into a single custom lockup; keep corporate signatures in designated corner/footer zones only.

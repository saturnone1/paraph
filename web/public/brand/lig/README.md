# LIG Defense & Aerospace Private Brand Assets

Official LIG Defense & Aerospace CI signature files are **not committed to public remotes**.

## Local / Internal LIG Build

To render official LIG signatures in corner/footer areas (login footer, sidebar bottom, console footer) during local or internal LIG builds:

1. Place unmodified official CI PNGs into `web/public/brand/lig/private/` (gitignored):
   - `lig-dna-short-blue.png` (for light theme surfaces)
   - `lig-dna-short-white.png` (for dark theme surfaces)
2. Build or run Vite with `VITE_LIG_ARTWORK=true`:
   ```sh
   VITE_LIG_ARTWORK=true vite build
   ```

## Public / Default Build Fallback

When `VITE_LIG_ARTWORK` is unset or not `"true"`, the UI does not request `/brand/lig/private/*` and renders a restrained text attribution (`LIG Defense & Aerospace`) in the corner footer instead.

## Compliance Rules

- Never alter, recolor, crop, or recombine official LIG CI signatures.
- Keep the LIG corporate mark strictly in small corner/footer zones — never large or centered above product headings.
- Never commit `web/public/brand/lig/private/` to public Git repositories.

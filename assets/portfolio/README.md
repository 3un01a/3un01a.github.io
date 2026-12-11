# Portfolio assets

Drop files into the folder for each section — they appear on /portfolio/
automatically (the dev server picks them up on its own; on GitHub Pages,
commit and push).

    generative-ai/       → "Generative AI"
    photography-film/    → "Photography & Film"

## Files

- **Images** — .jpg .jpeg .png .webp .gif .avif
  Shown at 16:9 (cropped to fill). ~1600–2400px wide is plenty.
- **Videos** — .mp4 .webm .mov
  Play in the pop-up. Add an image with the **same name** to use it as the
  thumbnail (`reel.mp4` + `reel.jpg`); otherwise the first frame is used.
  Keep files small — GitHub rejects files over 100 MB and warns past 50 MB.
  For longer films, use YouTube/Vimeo (see below).

## Names → titles and order

- The title comes from the file name: `neon-shrine.jpg` → NEON SHRINE
  (`-` and `_` become spaces).
- Pieces are sorted by file name. Prefix a number to set the order; it's
  hidden from the title: `01-neon-shrine.jpg`, `02-harbor.jpg`, …

## Optional extras — _data/portfolio.yml

Only needed to override a title, add Japanese titles / alt text, or add
YouTube/Vimeo pieces (which can't be dropped in as files). See that file.

## Thumbnails (fast loading)

After adding or changing files, run:

    python3 scripts/make-portfolio-thumbs.py

It writes small 1280px JPEGs to assets/portfolio-thumbs/ — the grid shows
those, the pop-up still opens your originals. For videos it picks the most
representative frame (saliency, sharpness, colour, exposure) and trims
letterbox bars. Add --report to see the scores, --force to redo everything.
Pieces without a thumbnail still work, they just load the original.


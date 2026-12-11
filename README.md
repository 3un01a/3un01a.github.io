# 3un01a.github.io

Personal site. Jekyll + GitHub Pages. Visual language borrowed from
[sacred.computer](https://www.sacred.computer/) via the SRCL CSS.

## structure

```
.
├── _config.yml                # site metadata + nav
├── _layouts/
│   ├── default.html           # base shell — header, footer, dividers
│   └── post.html              # individual blog post
├── _includes/
│   ├── head.html              # <head> contents
│   ├── header.html            # site logo + nav row
│   └── footer.html            # copyright + links
├── _posts/                    # blog posts (YYYY-MM-DD-slug.md)
├── assets/css/
│   ├── global.css             # SRCL global stylesheet (verbatim)
│   ├── fonts.css              # SRCL @font-face block (all monospace faces)
│   └── site.css               # this site's additions (layout, header, lists)
├── index.html                 # home
├── blog/index.html            # blog listing
├── work/index.html            # selected work
└── about.md                   # about
```

## running locally

GitHub Pages pins a Jekyll version that needs Ruby 3.x. The system Ruby
on macOS (2.6) is too old. Install a recent Ruby first — for example:

```sh
# with Homebrew
brew install ruby
echo 'export PATH="/opt/homebrew/opt/ruby/bin:$PATH"' >> ~/.zshrc
exec zsh

# then, in this directory:
bundle install
bundle exec jekyll serve --livereload
```

Visit <http://127.0.0.1:4000>.

## adding a blog post

Create `_posts/YYYY-MM-DD-slug.md` with front-matter:

```yaml
---
title: post title
date: YYYY-MM-DD
tags: [tag1, tag2]
description: short summary for SEO + feed.
---
```

The `post` layout is applied automatically.

## theming

The SRCL palette is fully variable-driven. Toggle theme + tint + font by
swapping the body class in `_layouts/default.html`:

- **theme** — `theme-light`, `theme-dark`
- **tint** — `tint-green`, `tint-blue`, `tint-red`, `tint-yellow`, `tint-purple`, `tint-orange`, `tint-pink` (optional — combine with a theme)
- **font** — any `font-use-*` class from `assets/css/fonts.css` (e.g. `font-use-geist-mono`, `font-use-departure-mono`, `font-use-jet-brains-mono`)

Example — light theme with a green tint and Departure Mono:

```html
<body class="theme-light tint-green font-use-departure-mono">
```

## deploying

Push to `main`. GitHub Pages auto-builds the `3un01a.github.io` user-site.

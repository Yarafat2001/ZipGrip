# Self-hosted fonts

ZipGrip self-hosts the `latin` and `latin-ext` WOFF2 subsets of its two brand typefaces so the
storefront has no runtime dependency on third-party font CDNs. Both families are distributed under
the [SIL Open Font License 1.1](https://openfontlicense.org/).

| File | Family | Axes | Upstream |
| --- | --- | --- | --- |
| `instrument-sans-latin.woff2`, `instrument-sans-latin-ext.woff2` | Instrument Sans | weight 400–700, stretch 100% | <https://fonts.google.com/specimen/Instrument+Sans> |
| `newsreader-latin.woff2`, `newsreader-latin-ext.woff2` | Newsreader | weight 400–600, optical size 6–72 | <https://fonts.google.com/specimen/Newsreader> |

The files were fetched from Google Fonts' `fonts.gstatic.com` CDN and are unchanged. They are
declared in `src/index.css` and preloaded from `index.html`.

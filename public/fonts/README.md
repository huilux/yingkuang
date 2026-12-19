# Offline watermark fonts

The [font catalog](../../src/font-catalog.json) contains 15 families. The [manifest](sources.json) records source files and SHA-256 digests at a fixed [Google Fonts](https://github.com/google/fonts) revision. Twelve families use the original files. The Inter text face and two Chinese subsets have separate input and output digests, independent internal names and reproducible build instructions below.

| Family in the editor | Watermark use | Editor weights |
|---|---|---|
| Inter | Camera models, exposure data, dates and captions | Variable 400–700 |
| JetBrains Mono | Fixed-width exposure data and coordinates | Variable 400–700 |
| Roboto Condensed | Long camera and lens names | Variable 400–700 |
| Noto Sans SC (subset) | Simplified Chinese names and labels | Variable 400–700 |
| Noto Serif SC (subset) | Chinese print captions and book titles | Variable 400–700 |
| Cormorant Garamond | Elegant Latin names and larger titles | Variable 400–700 |
| Caveat | Casual handwritten captions on prints | Variable 400–700 |
| Allura | Short Latin handwritten signatures | Regular only |
| Long Cang | Chinese cursive signatures | Regular only |
| Sacramento | Thin Latin handwritten signatures | Regular only |
| Cinzel | Classical inscription-style Latin names | Variable 400–700 |
| Space Mono | Monospace film parameters | Regular and Bold |
| Outfit | Geometric labels | Variable 400–700 |
| Antonio | Narrow headlines | Variable 400–700 |
| Instrument Serif | Editorial typography | Regular only |

Caveat uses one unmodified variable TTF for all four editor weights. Its [original license](caveat/OFL.txt) ships with the font. In a mixed Chinese and English caption, Latin text uses Caveat and Han characters use Long Cang.

The editor offers 400, 500, 600 and 700. Single-weight faces keep their regular outlines. Space Mono uses Regular at 400 and 500, and Bold at 600 and 700.

## Inter text face

Saved layouts still select `Inter`. The editor and native renderer both use Yingkuang Inter Text, derived from Inter under the [SIL Open Font License](inter/OFL.txt). The upstream optical size axis is pinned at its default of 14. Only the weight axis remains variable, so measuring a large em in Canvas cannot switch the design to the display master.

To reproduce the installed file, save the upstream TTF from [the manifest](sources.json) outside the public font directory. Use fontTools 4.62.1. The [builder](../../scripts/prepare-inter.py) verifies the upstream digest before instancing the font.

```sh
python3 scripts/prepare-inter.py 'test-output/upstream/Inter[opsz,wght].ttf' --check
```

## Chinese coverage

Yingkuang Sans SC and Yingkuang Serif SC are modified OFL fonts derived from Noto Sans SC and Noto Serif SC. The editor labels both as subsets. The original logical IDs remain stable for saved templates. Each includes all 6,763 GB 2312 Han characters plus 298 characters for names, locations and photography captions. Latin and Greek letters, punctuation, symbols and units are also included. Large and uncommon character sets, extra writing modes, hinting and unused layout tables are omitted. The weight axis runs from 400 to 700.

The selected face supplies its own glyphs first. Modern sans-serif and monospace faces use the Chinese sans subset, Western serif faces use the Chinese serif subset, and handwritten signatures keep Long Cang. Space Mono and Inter cover additional symbols. The preview and native exporter share these choices. Preflight reports any missing characters so a user can import a suitable TTF or OTF. A missing personal font still requires the original file.

## Rebuilding the subsets

Use fontTools 4.62.1. Save the two upstream TTFs from the manifest as `NotoSansSC.ttf` and `NotoSerifSC.ttf` in an ignored directory. Run the following from the repository root. The script verifies both input digests. It never reads user photos or names.

```sh
python3 scripts/subset-chinese-fonts.py test-output/font-p1 --check
```

Omit `--check` to regenerate both files in this directory. When intentionally updating a subset, review the character list, record the new digest and count in `sources.json`, and run `node --test scripts/font-assets.test.mjs scripts/font-glyphs.test.mjs`. Run the WebKit ink checks and native parity tests before distribution. Keep full CJK originals out of the application assets.

## Redistribution

Keep each family's original copyright notices and `OFL.txt` with the font. The font license is separate from the application's MIT license. The [SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/) permits bundling and redistribution with software under its conditions. Font files cannot be sold on their own. Modified fonts remain under the OFL and must respect Reserved Font Names. Images created with the fonts do not inherit the font license.

Locally imported fonts are outside the bundled catalog and its redistribution terms.

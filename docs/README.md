# The guide

`daily-oof-guide.pdf` explains the product to someone who has never seen it:
what it is for, every feature, and every easter egg. It is written to be handed
to a person, not read by a developer.

It is generated from `daily-oof-guide.html`, which is the source of truth. To
rebuild the PDF after editing the HTML:

```bash
cd docs && python3 -m http.server 8099 &
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless --disable-gpu --no-pdf-header-footer --virtual-time-budget=12000 \
  --print-to-pdf="daily-oof-guide.pdf" "http://localhost:8099/daily-oof-guide.html"
```

It has to be served over http rather than opened as a file: the fonts come from
Google Fonts and the logo is a separate SVG, and `file://` blocks both.

Every line of product copy quoted in it was taken from `lib/copy.ts`. If the
voice changes there, it is stale here.

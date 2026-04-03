# Implementation: Trump Truth Social Word Cloud

## Overview

An interactive word cloud visualisation of Donald Trump's posts on Truth Social (February 2022 – present), built with a two-stage pipeline:

1. **Python preprocessing** — downloads 32 000+ posts from a HuggingFace dataset, tokenises text, computes word frequencies grouped by month, and writes a static JSON file.
2. **D3.js frontend** — reads the JSON, lets the user filter by date range using a dual-handle slider, and renders the cloud using the `d3-cloud` layout library.

---

## Architecture

```
HuggingFace (chrissoria/trump-truth-social)
        │
        │  datasets library (Python)
        ▼
  process_data.py
        │
        │  JSON: { periods: { "YYYY-MM": [{text, value}, …] }, date_range }
        ▼
  data/word_frequencies.json   (≈ 400 KB)
        │
        │  d3.json() fetch
        ▼
  app.js + index.html
        │
        │  d3-cloud layout → SVG <text> elements
        ▼
  Interactive word cloud in the browser
```

---

## File Structure

```
word-cloud-trump-tweets/
├── index.html                          # Page shell, CDN script tags
├── style.css                           # Dark-mode styles
├── app.js                              # D3 word cloud logic
├── process_data.py                     # Python preprocessing script
├── requirements.txt                    # Python deps (datasets, pandas)
├── data/
│   └── word_frequencies.json           # Generated — not committed to source control
└── IMPLEMENTATION_word_cloud_feature.md
```

---

## Python Preprocessing (`process_data.py`)

### Dataset

Uses the HuggingFace `datasets` library to stream the dataset:

```python
from datasets import load_dataset
ds = load_dataset("chrissoria/trump-truth-social", split="train")
# 32 312 rows, columns include: text, date, replies_count, favourites_count, …
```

### Tokenisation

Simple regex tokeniser — extracts lowercase alphabetic tokens of 3+ characters:

```python
re.findall(r"\b[a-z]{3,}\b", text.lower())
```

### Stop-word filtering

Two-layer blocklist is applied:

1. **Standard English stopwords** — embedded directly in the script (avoids NLTK SSL issues on macOS with Python 3.13).
2. **Custom blocklist** — high-frequency but low-signal words grouped into categories:
   - *Identity/name noise*: `trump`, `donald`, `president`, `realdonaldtrump`, `donaldjtrump`
   - *URL/platform metadata fragments*: `https`, `http`, `www`, `com`, `html`, `truthsocial`, `users`, `statuses`, `rsbnetwork`, `foxnews`
   - *Generic verbs*: `like`, `get`, `make`, `take`, `stop`, `win`, `done`, `working`, `come`, `put`, `run`, `try`, `keep`, `use`, `give`, `ask`, `find`, `send`, `call`, `tell`, `show`, `open`, `end` …
   - *Generic adjectives/adverbs*: `big`, `good`, `bad`, `hard`, `highly`, `incredible`, `great`, `total`, `complete`, `always`, `ever`, `every`, `never`, `nothing`, `old`, `new`, `next`, `last`, `long`, `large`, `full`, `real`, `true`, `wrong`, `right`, `left`, `well`, `little`, `huge`, `strong`
   - *Generic quantity words*: `one`, `two`, `three`, `many`, `much`, `even`, `few`, `lot`
   - *Generic time words*: `first`, `second`, `time`, `year`, `years`, `day`, `days`, `today`, `week`, `month`
   - *Generic nouns*: `people`, `world`, `way`, `back`, `place`, `thing`, `things`, `part`, `point`, `man`, `men`

### Monthly bucketing

```python
month_key = date[:7]          # "2022-02" from "2022-02-14"
monthly_counters[month_key].update(tokens)
```

### Output format

```json
{
  "periods": {
    "2022-02": [
      {"text": "great",  "value": 45},
      {"text": "people", "value": 38},
      …
    ],
    "2022-03": […],
    …
  },
  "date_range": ["2022-02", "2026-04"]
}
```

- Up to **300 top words** are kept per month (before global pruning).
- Words appearing fewer than **5 times globally** are discarded.
- Output size: ~400 KB for 50 months of data.

---

## Frontend (`app.js`)

### Library choices

| Library | Version | Why |
|---|---|---|
| D3.js | v7 | Data joins, scales, transitions, SVG manipulation |
| d3-cloud | 1.2.7 | Jason Davies' word-cloud placement algorithm (packs words without overlap using a bitmap collision mask) |

Both loaded from jsDelivr CDN — no build step required.

### Data aggregation

When the date range changes, `aggregateWords(startIdx, endIdx)` sums word counts across all selected monthly buckets:

```js
for (let i = s; i <= e; i++) {
  for (const { text, value } of allData.periods[months[i]]) {
    agg.set(text, (agg.get(text) || 0) + value);
  }
}
// Sort descending, take top 150 words
```

### Font size scaling

Uses a square-root power scale so the most-frequent words don't completely dwarf rare ones:

```js
d3.scalePow().exponent(0.5)
  .domain([minCount, maxCount])
  .range([13, maxFontSize])  // maxFontSize adapts to container width
```

### Colour scheme

Words are coloured by frequency rank quartile:

| Rank position | Colour | Meaning |
|---|---|---|
| Top 7% | Red `#e8412a` | Dominant words |
| 7–25% | Orange `#f97316` | Very common |
| 25–50% | Yellow `#facc15` | Common |
| 50–75% | Blue `#60a5fa` | Moderate |
| 75–100% | Lime `#a3e635` | Less common |

### Word cloud layout (d3-cloud)

The `d3.layout.cloud()` from Jason Davies uses a **bitmap-based collision algorithm** to place words without overlap:

```js
d3.layout.cloud()
  .size([width, height])
  .words(topWords)
  .padding(4)
  .rotate(() => Math.random() < 0.35 ? 90 : 0)
  .font("Inter, system-ui, sans-serif")
  .fontSize(d => fontScale(d.value))
  .on("end", placed => drawWords(placed))
  .start();
```

Words that don't fit in the canvas are silently dropped by the algorithm (this is expected behaviour — the most frequent words always fit).

### Smooth transitions

Words use D3's data join pattern with keying by `text` so transitions are smooth when the date range changes:

- **Exiting words** fade out (`opacity → 0`) then are removed.
- **Entering words** appear at their target position and fade in.
- **Updating words** animate to their new size, position, and colour.

To prevent layout race conditions (d3-cloud is asynchronous), a `layoutActive` / `pendingLayout` flag pair ensures only one layout runs at a time, queuing the most recent request.

### Dual-handle slider

Built with two overlapping `<input type="range">` elements sharing the same track. CSS positions both absolutely over the track and makes only their thumbs pointer-interactive. A `<div class="slider-fill">` is updated on each `input` event to fill the selected range in red.

---

## Running Locally

```bash
# 1. Install Python dependencies
pip install -r requirements.txt

# 2. Generate word frequency data (runs once; takes ~30s)
python3 process_data.py

# 3. Serve the frontend
python3 -m http.server 8080

# 4. Open in browser
open http://localhost:8080
```

> **Note:** `data/word_frequencies.json` is a generated artifact and should be added to `.gitignore`.

---

## Technologies Considered

### Word cloud library alternatives

| Option | Verdict |
|---|---|
| `d3-cloud` (Jason Davies) | ✅ Chosen — best D3 integration, bitmap collision is efficient, widely used in production |
| `wordcloud2.js` | ❌ Canvas-based, harder to animate or make accessible |
| Pure D3 force simulation | ❌ Much slower for text placement, produces less aesthetically pleasing results |
| React + `react-wordcloud` | ❌ Adds unnecessary complexity for a static page |

### Date range slider alternatives

| Option | Verdict |
|---|---|
| Two native `<input type="range">` (dual-handle trick) | ✅ Chosen — zero dependencies, works everywhere |
| noUiSlider | ❌ Extra dependency for marginal UX gain |
| D3 brush | ❌ More complex to wire up for a 1D slider |

### Data delivery alternatives

| Option | Verdict |
|---|---|
| Pre-processed static JSON (chosen) | ✅ No backend, fast load, works offline |
| Python API server | ❌ Requires running server, adds deployment complexity |
| Fetch Parquet directly in browser | ❌ Browser Parquet parsing is fragile; CORS issues with HuggingFace |

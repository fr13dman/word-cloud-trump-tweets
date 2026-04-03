# Trump Truth Social Word Cloud

An interactive word cloud visualising the language Donald Trump used across his Truth Social posts from February 2022 to present. Words are sized by frequency and the date range can be filtered with a dual-handle slider.

![Word cloud showing all 50 months of Trump Truth Social posts](screenshot.png)

---

## Data Source

**Dataset:** [`chrissoria/trump-truth-social`](https://huggingface.co/datasets/chrissoria/trump-truth-social) on HuggingFace

- **32,312 posts** scraped from [Truth Social](https://truthsocial.com)
- Covers **February 2022 – April 2026** (50 months)
- Each row includes: `text`, `date`, `replies_count`, `favourites_count`, `reblogs_count`
- Loaded via the HuggingFace [`datasets`](https://huggingface.co/docs/datasets) Python library

> **Note:** This project does not redistribute the dataset. It downloads it at preprocessing time and stores only aggregated word frequency counts locally.

---

## How It Works

The project is split into two stages:

```
HuggingFace dataset
        │
        │  Python (process_data.py)
        ▼
data/word_frequencies.json   (~400 KB, per-month word counts)
        │
        │  D3.js + d3-cloud (app.js)
        ▼
Interactive word cloud in the browser
```

### 1. Python Preprocessing (`process_data.py`)

Runs once to produce the static data file:

- Downloads the dataset from HuggingFace
- Tokenises every post with a simple regex (`\b[a-z]{3,}\b`)
- Filters tokens against a two-layer blocklist:
  - Standard English stopwords (embedded — no NLTK dependency)
  - A custom blocklist of high-frequency, low-signal words grouped by type:

    | Category | Examples |
    |---|---|
    | Identity / name noise | `trump`, `donald`, `president`, `donaldjtrump` |
    | URL / platform metadata | `truthsocial`, `users`, `statuses`, `html`, `foxnews` |
    | Generic verbs | `make`, `take`, `stop`, `win`, `come`, `give`, `find`, `call` … |
    | Generic adjectives / adverbs | `great`, `big`, `good`, `hard`, `highly`, `never`, `new`, `left`, `right` … |
    | Generic time words | `time`, `year`, `day`, `today`, `first`, `week`, `month` |
    | Generic nouns | `people`, `world`, `way`, `back`, `thing`, `man` |

- Aggregates surviving word counts **per calendar month**
- Discards words that appear fewer than **5 times globally**
- Keeps the **top 300 words per month**
- Writes `data/word_frequencies.json`

### 2. D3.js Frontend (`app.js` + `index.html`)

A fully static single-page app — no build step, no backend:

- Loads `data/word_frequencies.json` via `d3.json()`
- A **dual-handle date range slider** lets you select any sub-range of months
- Word counts for all months in the selected range are summed, and the **top 150 words** are passed to the layout
- Font size uses a **square-root power scale** so dominant words don't dwarf everything else
- Words are coloured by frequency rank quartile (red → orange → yellow → blue → lime)
- Layout is computed by [`d3-cloud`](https://github.com/jasondavies/d3-cloud) (Jason Davies), which uses bitmap collision detection to pack words without overlap
- Smooth enter/update/exit **D3 transitions** animate the cloud when the date range changes

---

## File Structure

```
word-cloud-trump-tweets/
├── index.html                       # Page shell, CDN script tags
├── style.css                        # Dark-mode styles
├── app.js                           # D3 word cloud logic
├── process_data.py                  # Python preprocessing script
├── requirements.txt                 # Python dependencies
├── data/
│   └── word_frequencies.json        # Generated — not in source control
├── README.md
└── IMPLEMENTATION_word_cloud_feature.md   # Deep-dive technical notes
```

---

## Prerequisites

- **Python 3.10+**
- **pip**
- A modern web browser (Chrome, Firefox, Safari, Edge)
- No Node.js or build tools required

---

## Setup & Running

### Step 1 — Install Python dependencies

```bash
pip install -r requirements.txt
```

This installs:
- `datasets` — HuggingFace dataset loader
- `pandas` — used internally by `datasets` for Parquet handling

### Step 2 — Generate the word frequency data

```bash
python3 process_data.py
```

Expected output:

```
Loading dataset 'chrissoria/trump-truth-social' …
Processing 32,312 posts …
Vocabulary size after pruning: 8,489 unique words
Wrote data/word_frequencies.json (404.5 KB, 50 months)
```

This takes around **15–30 seconds** on first run (dataset is downloaded and cached by HuggingFace). Subsequent runs use the local cache and complete in ~5 seconds.

> The generated `data/word_frequencies.json` file is a local artifact and is not committed to source control. You only need to re-run this script if you want to refresh the data.

### Step 3 — Serve the frontend

The app requires a local HTTP server (the browser blocks `d3.json()` over `file://`):

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) in your browser.

---

## Usage

- **Drag the left handle** on the date slider to set the start month
- **Drag the right handle** to set the end month
- The word cloud re-renders automatically as you move either handle
- **Hover over any word** to see its exact count for the selected period
- Word size reflects relative frequency; colour reflects rank within the current selection

---

## Customisation

To tweak which words appear, edit the `CUSTOM_BLOCKLIST` set in `process_data.py` and re-run `python3 process_data.py` to regenerate the data file. No changes to the frontend are needed.

To display more or fewer words at once, adjust `MAX_WORDS` at the top of `app.js`.

---

## Dependencies

| Library | Version | Usage |
|---|---|---|
| [D3.js](https://d3js.org) | v7 | Data joins, scales, SVG transitions |
| [d3-cloud](https://github.com/jasondavies/d3-cloud) | 1.2.7 | Word placement with bitmap collision |
| [datasets](https://huggingface.co/docs/datasets) | ≥2.18.0 | HuggingFace dataset loader (Python) |
| [pandas](https://pandas.pydata.org) | ≥2.0.0 | Parquet support for `datasets` (Python) |

D3 and d3-cloud are loaded from the [jsDelivr CDN](https://www.jsdelivr.com) — no local installation required.

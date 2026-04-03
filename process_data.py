#!/usr/bin/env python3
"""
Download Trump Truth Social posts from HuggingFace, compute monthly word
frequencies, and write data/word_frequencies.json for the D3 word cloud.
"""

import json
import os
import re
from collections import Counter, defaultdict

from datasets import load_dataset

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

# Standard English stopwords (embedded to avoid NLTK SSL issues on macOS)
ENGLISH_STOPWORDS = {
    "i", "me", "my", "myself", "we", "our", "ours", "ourselves", "you",
    "your", "yours", "yourself", "yourselves", "he", "him", "his", "himself",
    "she", "her", "hers", "herself", "it", "its", "itself", "they", "them",
    "their", "theirs", "themselves", "what", "which", "who", "whom", "this",
    "that", "these", "those", "am", "is", "are", "was", "were", "be", "been",
    "being", "have", "has", "had", "having", "do", "does", "did", "doing",
    "a", "an", "the", "and", "but", "if", "or", "because", "as", "until",
    "while", "of", "at", "by", "for", "with", "about", "against", "between",
    "into", "through", "during", "before", "after", "above", "below", "to",
    "from", "up", "down", "in", "out", "on", "off", "over", "under", "again",
    "further", "then", "once", "here", "there", "when", "where", "why", "how",
    "all", "both", "each", "few", "more", "most", "other", "some", "such",
    "no", "nor", "not", "only", "own", "same", "so", "than", "too", "very",
    "can", "will", "just", "don", "should", "now", "any", "may", "also",
    "would", "could", "has", "its", "been", "him", "his", "her",
}

DATASET_ID = "chrissoria/trump-truth-social"
OUTPUT_PATH = "data/word_frequencies.json"
TOP_WORDS_PER_MONTH = 300   # kept per period (JS will take top N for display)
MIN_GLOBAL_COUNT = 5        # discard words rarer than this globally

# Words that appear constantly but add no insight
CUSTOM_BLOCKLIST = {
    # Identity / name noise
    "trump", "donald", "president", "realdonaldtrump", "donaldjtrump",

    # URL / platform / metadata fragments
    "https", "http", "www", "com", "org", "html",
    "truthsocial", "users", "statuses",
    "rsbnetwork", "foxnews",

    # Generic verbs
    "like", "get", "got", "make", "made", "said", "say", "says",
    "let", "see", "look", "know", "going", "want", "need",
    "take", "stop", "must", "win", "won", "done", "working", "work",
    "come", "coming", "put", "run", "try", "keep", "use", "used",
    "give", "gave", "ask", "asked", "find", "found", "send", "sent",
    "call", "told", "tell", "goes", "went", "show", "shown",
    "open", "opened", "end", "ended",

    # Generic adjectives / adverbs
    "big", "good", "bad", "hard", "highly", "incredible", "great",
    "total", "complete", "always", "ever", "every", "never", "nothing",
    "old", "new", "next", "last", "long", "large", "full", "real", "true",
    "wrong", "right", "left", "well", "little", "huge", "strong",

    # Generic quantity / number words
    "one", "two", "three", "many", "much", "even", "few", "lot",

    # Generic time words
    "first", "second", "third", "time", "year", "years", "day", "days",
    "today", "week", "weeks", "month", "months",

    # Generic nouns
    "people", "world", "way", "back", "place", "thing", "things",
    "part", "point", "hand", "man", "men", "ago",

    # Filler / social media noise
    "lol", "via", "amp", "lol",
}

BLOCKLIST = ENGLISH_STOPWORDS | CUSTOM_BLOCKLIST


def tokenize(text: str) -> list[str]:
    """Lowercase, extract alphabetic tokens of 3+ characters."""
    return [
        tok for tok in re.findall(r"\b[a-z]{3,}\b", text.lower())
        if tok not in BLOCKLIST
    ]


def main() -> None:
    print(f"Loading dataset '{DATASET_ID}' …")
    ds = load_dataset(DATASET_ID, split="train")

    # Global counter used for minimum-frequency pruning
    global_counter: Counter = Counter()
    # Monthly counters: {"2022-02": Counter, ...}
    monthly_counters: dict[str, Counter] = defaultdict(Counter)

    print(f"Processing {len(ds):,} posts …")
    for row in ds:
        text = row.get("text") or ""
        date = row.get("date") or ""
        if not text or not date:
            continue

        month_key = date[:7]  # "YYYY-MM"
        tokens = tokenize(text)
        monthly_counters[month_key].update(tokens)
        global_counter.update(tokens)

    # Build pruned set of words that appear at least MIN_GLOBAL_COUNT times
    allowed = {w for w, c in global_counter.items() if c >= MIN_GLOBAL_COUNT}
    print(f"Vocabulary size after pruning: {len(allowed):,} unique words")

    sorted_months = sorted(monthly_counters.keys())

    periods: dict[str, list[dict]] = {}
    for month in sorted_months:
        counter = monthly_counters[month]
        # Filter to allowed words, take top N
        top_words = [
            {"text": word, "value": count}
            for word, count in counter.most_common(TOP_WORDS_PER_MONTH * 2)
            if word in allowed
        ][:TOP_WORDS_PER_MONTH]
        if top_words:
            periods[month] = top_words

    payload = {
        "periods": periods,
        "date_range": [sorted_months[0], sorted_months[-1]],
    }

    os.makedirs("data", exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    size_kb = os.path.getsize(OUTPUT_PATH) / 1024
    print(f"Wrote {OUTPUT_PATH} ({size_kb:.1f} KB, {len(periods)} months)")


if __name__ == "__main__":
    main()

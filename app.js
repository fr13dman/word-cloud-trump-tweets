/* ============================================================
   Trump Truth Social Word Cloud — app.js
   D3 v7 + d3-cloud (Jason Davies)
   ============================================================ */

(function () {
  "use strict";

  // ── Constants ──────────────────────────────────────────────
  const DATA_URL    = "data/word_frequencies.json";
  const MAX_WORDS   = 150;   // words passed to the cloud layout
  const PADDING     = 4;     // px between words
  const ROTATE_PROB = 0.35;  // fraction of words that get a 90° rotation
  const FONT_FAMILY = "Inter, system-ui, sans-serif";

  // Five-colour palette (frequency quartiles + top tier)
  const COLOR_SCALE = d3.scaleOrdinal([
    "#e8412a",   // top words  — Trump red
    "#f97316",   // q4         — orange
    "#facc15",   // q3         — yellow
    "#60a5fa",   // q2         — blue
    "#a3e635",   // q1         — lime
  ]);

  // ── State ──────────────────────────────────────────────────
  let allData      = null;   // parsed JSON payload
  let months       = [];     // sorted array of "YYYY-MM" strings
  let startIdx     = 0;
  let endIdx       = 0;
  let layoutActive = false;
  let pendingLayout= false;

  // ── DOM refs ───────────────────────────────────────────────
  const svg            = d3.select("#cloud-svg");
  const loadingOverlay = document.getElementById("loading-overlay");
  const errorOverlay   = document.getElementById("error-overlay");
  const dateDisplay    = document.getElementById("date-display");
  const rangeStart     = document.getElementById("range-start");
  const rangeEnd       = document.getElementById("range-end");
  const sliderFill     = document.getElementById("slider-fill");
  const labelStart     = document.getElementById("label-start");
  const labelEnd       = document.getElementById("label-end");
  const statMonths     = document.getElementById("stat-months");
  const statWords      = document.getElementById("stat-words");
  const statTotal      = document.getElementById("stat-total");
  const tooltip        = document.getElementById("tooltip");
  const ttWord         = document.getElementById("tt-word");
  const ttCount        = document.getElementById("tt-count");

  // SVG group that holds all word <text> elements
  let wordsGroup = null;

  // ── Entry point ────────────────────────────────────────────
  d3.json(DATA_URL)
    .then(init)
    .catch(() => {
      loadingOverlay.style.display = "none";
      errorOverlay.style.display   = "flex";
    });

  // ── Initialise ─────────────────────────────────────────────
  function init(data) {
    allData = data;
    months  = Object.keys(data.periods).sort();

    startIdx = 0;
    endIdx   = months.length - 1;

    // Configure sliders
    rangeStart.max = months.length - 1;
    rangeEnd.max   = months.length - 1;
    rangeStart.value = 0;
    rangeEnd.value   = months.length - 1;

    labelStart.textContent = formatMonth(months[0]);
    labelEnd.textContent   = formatMonth(months[months.length - 1]);

    rangeStart.addEventListener("input", onSliderChange);
    rangeEnd.addEventListener("input",   onSliderChange);

    // Set up SVG group (centred; cloud layout positions from centre)
    wordsGroup = svg.append("g").attr("class", "words-group");
    centriseGroup();
    window.addEventListener("resize", onResize);

    loadingOverlay.style.display = "none";
    renderCloud();
  }

  // ── Slider interaction ──────────────────────────────────────
  function onSliderChange() {
    let s = +rangeStart.value;
    let e = +rangeEnd.value;

    // Prevent handles from crossing
    if (s > e) {
      if (this === rangeStart) { s = e; rangeStart.value = s; }
      else                     { e = s; rangeEnd.value   = e; }
    }

    startIdx = s;
    endIdx   = e;

    updateSliderFill();
    renderCloud();
  }

  function updateSliderFill() {
    const pct = (v) => (v / (months.length - 1)) * 100;
    sliderFill.style.left  = pct(startIdx) + "%";
    sliderFill.style.width = (pct(endIdx) - pct(startIdx)) + "%";
  }

  // ── Data aggregation ────────────────────────────────────────
  function aggregateWords(s, e) {
    const agg = new Map();  // word → total count

    for (let i = s; i <= e; i++) {
      const period = allData.periods[months[i]];
      if (!period) continue;
      for (const { text, value } of period) {
        agg.set(text, (agg.get(text) || 0) + value);
      }
    }

    // Sort descending, take top N
    return Array.from(agg.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_WORDS)
      .map(([text, value]) => ({ text, value }));
  }

  // ── Word cloud rendering ────────────────────────────────────
  function renderCloud() {
    const words = aggregateWords(startIdx, endIdx);
    updateStats(words);
    updateDateDisplay();

    if (layoutActive) {
      pendingLayout = true;
      return;
    }

    runLayout(words);
  }

  function runLayout(words) {
    if (!words.length) return;

    layoutActive  = true;
    pendingLayout = false;

    const { width, height } = cloudDimensions();
    const fontScale = buildFontScale(words);

    d3.layout.cloud()
      .size([width, height])
      .words(words.map(d => ({ ...d })))
      .padding(PADDING)
      .rotate(() => (Math.random() < ROTATE_PROB ? 90 : 0))
      .font(FONT_FAMILY)
      .fontSize(d => fontScale(d.value))
      .on("end", placed => {
        drawWords(placed, width, height);
        layoutActive = false;

        // If a new render was requested while layout was running, do it now
        if (pendingLayout) {
          const fresh = aggregateWords(startIdx, endIdx);
          updateStats(fresh);
          runLayout(fresh);
        }
      })
      .start();
  }

  function drawWords(placed, width, height) {
    // Build lookup of previously rendered positions for smooth transitions
    const prevPos = new Map();
    wordsGroup.selectAll("text.cloud-word").each(function (d) {
      prevPos.set(d.text, { x: d.x, y: d.y, size: d.size });
    });

    // Colour assignment by rank quartile
    const n = placed.length;
    const colorForRank = (i) => {
      const frac = i / Math.max(n - 1, 1);
      if (frac < 0.07) return COLOR_SCALE(0);
      if (frac < 0.25) return COLOR_SCALE(1);
      if (frac < 0.50) return COLOR_SCALE(2);
      if (frac < 0.75) return COLOR_SCALE(3);
      return COLOR_SCALE(4);
    };

    // Data join
    const sel = wordsGroup
      .selectAll("text.cloud-word")
      .data(placed, d => d.text);

    // EXIT — fade out removed words
    sel.exit()
      .transition().duration(400)
      .style("opacity", 0)
      .remove();

    // ENTER — new words start transparent at their target position
    const entered = sel.enter()
      .append("text")
      .attr("class", "cloud-word")
      .style("opacity", 0)
      .style("cursor", "default")
      .style("user-select", "none")
      .attr("text-anchor", "middle")
      .attr("transform", d => {
        const prev = prevPos.get(d.text);
        const x = prev ? prev.x : d.x;
        const y = prev ? prev.y : d.y;
        return `translate(${x},${y})rotate(${d.rotate})`;
      })
      .attr("font-size", d => {
        const prev = prevPos.get(d.text);
        return prev ? prev.size : d.size;
      })
      .attr("font-family", FONT_FAMILY)
      .attr("font-weight", "700")
      .on("mousemove", onWordMouseMove)
      .on("mouseleave", onWordMouseLeave)
      .text(d => d.text);

    // ENTER + UPDATE — animate to final position / size / colour
    entered.merge(sel)
      .transition().duration(600).ease(d3.easeCubicOut)
      .style("opacity", 1)
      .attr("transform", d => `translate(${d.x},${d.y})rotate(${d.rotate})`)
      .attr("font-size",  d => d.size + "px")
      .attr("fill", (d, i) => colorForRank(i));
  }

  // ── Font size scale ─────────────────────────────────────────
  function buildFontScale(words) {
    const counts = words.map(d => d.value);
    const [min, max] = d3.extent(counts);
    return d3.scalePow().exponent(0.5)
      .domain([min, max])
      .range([13, cloudMaxFontSize()]);
  }

  function cloudMaxFontSize() {
    const { width } = cloudDimensions();
    return Math.max(40, Math.min(90, width / 10));
  }

  // ── Dimensions ──────────────────────────────────────────────
  function cloudDimensions() {
    const el = document.querySelector(".cloud-card");
    return {
      width:  el ? el.clientWidth  : 900,
      height: el ? el.clientHeight : 600,
    };
  }

  function centriseGroup() {
    const { width, height } = cloudDimensions();
    wordsGroup.attr("transform", `translate(${width / 2},${height / 2})`);
  }

  function onResize() {
    centriseGroup();
    renderCloud();
  }

  // ── Tooltip handlers ────────────────────────────────────────
  function onWordMouseMove(event, d) {
    ttWord.textContent  = d.text.toUpperCase();
    ttCount.textContent = `${d.value.toLocaleString()} mention${d.value !== 1 ? "s" : ""}`;
    tooltip.style.opacity = "1";

    const pad = 12;
    const tw  = tooltip.offsetWidth;
    const th  = tooltip.offsetHeight;
    let   x   = event.clientX + pad;
    let   y   = event.clientY - th - pad;

    if (x + tw > window.innerWidth)  x = event.clientX - tw - pad;
    if (y < 0)                        y = event.clientY + pad;

    tooltip.style.left = x + "px";
    tooltip.style.top  = y + "px";
  }

  function onWordMouseLeave() {
    tooltip.style.opacity = "0";
  }

  // ── UI helpers ──────────────────────────────────────────────
  function updateDateDisplay() {
    if (startIdx === 0 && endIdx === months.length - 1) {
      dateDisplay.textContent = "All time";
    } else if (startIdx === endIdx) {
      dateDisplay.textContent = formatMonth(months[startIdx]);
    } else {
      dateDisplay.textContent =
        formatMonth(months[startIdx]) + " → " + formatMonth(months[endIdx]);
    }
  }

  function updateStats(words) {
    const n = endIdx - startIdx + 1;
    const total = words.reduce((s, d) => s + d.value, 0);
    statMonths.textContent = n.toLocaleString();
    statWords.textContent  = words.length.toLocaleString();
    statTotal.textContent  = total.toLocaleString();
  }

  function formatMonth(ym) {
    // "2022-11" → "Nov 2022"
    const [year, month] = ym.split("-");
    const date = new Date(+year, +month - 1, 1);
    return date.toLocaleString("en-US", { month: "short", year: "numeric" });
  }

  // Initialise slider fill on load (before data arrives)
  sliderFill.style.left  = "0%";
  sliderFill.style.width = "100%";

})();

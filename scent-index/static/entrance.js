"use strict";

(() => {
  const veil = document.getElementById("entrance-veil");
  const canvas = document.getElementById("entrance-particles");
  if (window.scentMotion.paused() || document.hidden) {
    veil.remove();
    return;
  }
  const context = canvas.getContext("2d");
  if (!context) {
    veil.remove();
    return;
  }

  const headings = { discover: "#title", library: "#library-title", evaluation: "#eval-title" };
  const surfaces = {
    discover: [".hero-image", "#brief", ".hero-actions .primary"],
    library: [".library-sources", ".family-strip", "#search"],
    evaluation: [".eval-guide article", ".case-inspector"],
  };
  const titles = {
    discover: ["255,217,143", "201,229,178"],
    library: ["209,240,179", "250,218,139"],
    evaluation: ["163,228,205", "224,237,160"],
  };
  const narrow = matchMedia("(max-width: 650px)");
  let width, height, stageStart, frame = 0, palette = titles.discover;
  let particles = [], finished = false;
  let seed = 6159;
  let unsubscribe = () => {};
  let releaseTimer;

  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function clamp(value, min = 0, max = 1) {
    return Math.max(min, Math.min(max, value));
  }

  function glyphPoints(heading) {
    if (!heading) return [];
    const sample = document.createElement("canvas");
    sample.width = Math.ceil(width);
    sample.height = Math.ceil(height);
    const brush = sample.getContext("2d", { willReadFrequently: true });
    if (!brush) return [];
    const style = getComputedStyle(heading);
    brush.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
    if ("letterSpacing" in brush) brush.letterSpacing = style.letterSpacing;
    brush.textBaseline = "middle";
    brush.fillStyle = "#fff";
    for (const node of heading.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      brush.fillText(node.textContent.trim(), rect.left, rect.top + rect.height * 0.51, rect.width);
    }
    const bounds = heading.getBoundingClientRect();
    const x = Math.max(0, Math.floor(bounds.x));
    const y = Math.max(0, Math.floor(bounds.y));
    const w = Math.min(Math.ceil(bounds.width), sample.width - x);
    const h = Math.min(Math.ceil(bounds.height), sample.height - y);
    if (w <= 0 || h <= 0) return [];
    const pixels = brush.getImageData(x, y, w, h).data;
    const gap = narrow.matches ? 3 : 4;
    const points = [];
    for (let row = 0; row < h; row += gap) {
      for (let col = 0; col < w; col += gap) {
        if (pixels[(row * w + col) * 4 + 3] > 135) points.push([x + col, y + row]);
      }
    }
    return points;
  }

  function edgePoints(selectors) {
    const points = [];
    for (const element of document.querySelectorAll(selectors.join(","))) {
      const box = element.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0 || box.bottom <= 0 || box.top >= height) continue;
      for (let x = box.left; x < box.right; x += 11) {
        if (box.top > 0) points.push([x, box.top]);
        if (box.bottom < height) points.push([x, box.bottom]);
      }
      for (let y = Math.max(box.top, 0); y < Math.min(box.bottom, height); y += 14) {
        points.push([box.left, y], [box.right, y]);
      }
    }
    return points;
  }

  function size() {
    if (finished) return;
    const ratio = Math.min(devicePixelRatio || 1, 1.7);
    width = veil.clientWidth;
    height = veil.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const view = document.documentElement.dataset.section || "discover";
    palette = titles[view] || titles.discover;
    const glyphs = glyphPoints(document.querySelector(headings[view] || headings.discover));
    const edges = edgePoints([".top", ".main-nav", ...(surfaces[view] || surfaces.discover)]);
    const count = narrow.matches ? 1150 : 2500;
    seed = 4157;
    particles = Array.from({ length: count }, (_, index) => {
      const glyph = index % 5 < 3 && glyphs.length;
      const target = glyph ? glyphs : edges;
      const point = target[Math.floor(random() * target.length)] || [random() * width, random() * height];
      return {
        tx: point[0] + (random() - 0.5) * (glyph ? 0.7 : 6),
        ty: point[1] + (random() - 0.5) * (glyph ? 0.7 : 6),
        x: (1.24 * random() - 0.12) * width, y: (1.32 * random() - 0.16) * height,
        delay: random() * 0.34,
        tint: random() > 0.62 ? 1 : 0,
        weight: glyph ? 0.74 + random() * 0.25 : 0.20 + random() * 0.28,
        radius: 0.58 + random() ** 2.8 * 1.8,
      };
    });
  }

  function finish() {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    clearTimeout(releaseTimer);
    unsubscribe();
    particles = [];
    window.removeEventListener("resize", size);
    window.removeEventListener("pointerdown", finish, true);
    window.removeEventListener("keydown", finish, true);
    veil.remove();
  }

  function tick(now) {
    if (finished) return;
    if (stageStart === undefined) stageStart = now;
    const elapsed = now - stageStart;
    const progress = clamp((elapsed - 125) / 1480);
    const visibility = clamp((elapsed - 95) / 400);
    if (elapsed >= 1880 && !veil.classList.contains("is-revealing")) {
      veil.classList.add("is-revealing");
      veil.dataset.phase = "revealing";
    } else if (progress === 1 && veil.dataset.phase === "gathering") {
      veil.dataset.phase = "assembled";
    } else if (elapsed >= 125 && veil.dataset.phase === "black") {
      veil.dataset.phase = "gathering";
    }
    context.clearRect(0, 0, width, height);
    for (const point of particles) {
      const lifetime = clamp((progress - point.delay) / (1 - point.delay));
      const settle = lifetime * lifetime * (3 - 2 * lifetime);
      const swing = Math.sin(lifetime * Math.PI) * 46;
      const x = point.x + (point.tx - point.x) * settle + Math.sin(point.y * 0.019) * swing;
      const y = point.y + (point.ty - point.y) * settle + Math.cos(point.x * 0.013) * swing;
      const opacity = visibility * point.weight * (0.54 + settle * 0.46);
      if (opacity < 0.04) continue;
      context.fillStyle = "rgba(" + palette[point.tint] + "," + opacity + ")";
      context.fillRect(x, y, point.radius, point.radius);
    }
    frame = requestAnimationFrame(tick);
  }

  veil.dataset.phase = "black";
  veil.classList.add("is-animating");
  releaseTimer = window.setTimeout(finish, 3200);
  veil.addEventListener("animationend", finish, { once: true });
  window.addEventListener("resize", size, { passive: true });
  window.addEventListener("pointerdown", finish, { capture: true, once: true });
  window.addEventListener("keydown", finish, { capture: true, once: true });
  unsubscribe = window.scentMotion.subscribe(paused => { if (paused) finish(); });

  requestAnimationFrame(() => {
    if (finished) return;
    size();
    frame = requestAnimationFrame(tick);
  });
})();

"use strict";

window.scentMotion = (() => {
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const subscribers = new Set();

  function apply() {
    document.documentElement.dataset.motion = preference.matches ? "paused" : "playing";
    subscribers.forEach(subscriber => subscriber(preference.matches));
  }

  preference.addEventListener("change", apply);
  function subscribe(subscriber) {
    subscribers.add(subscriber);
    return () => subscribers.delete(subscriber);
  }
  apply();
  return { paused: () => preference.matches, subscribe };
})();

(() => {
  const canvas = document.getElementById("site-particles");
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) return;

  const motion = window.scentMotion;
  const small = matchMedia("(max-width: 640px)");
  const colors = {
    discover: [[90, 110, 55], [168, 111, 52], [101, 131, 72], [203, 156, 75]],
    library: [[65, 113, 75], [124, 140, 65], [170, 124, 72], [65, 127, 109]],
    evaluation: [[56, 105, 104], [69, 124, 112], [138, 154, 82], [95, 122, 129]],
  };
  const patterns = { discover: [0.49, 0.18, -0.40], library: [0.56, 0.19, 0.65], evaluation: [0.41, 0.14, 1.3] };
  const shape = [...patterns.discover];
  const pointer = { x: -1000, y: -1000, active: false };
  const field = [];
  let sparks = [];
  let view = "discover";
  let ink, width = 0, height = 0, clock = 0, frame = 0, previous = 0;
  let paused = motion.paused();
  let seed = 94171;

  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function build() {
    seed = 94171;
    const count = small.matches ? 360 : 840;
    field.length = 0;
    for (let i = 0; i < count; i++) {
      field.push({
        x: random(), y: random(), spread: random() - 0.5, turn: random() * 6.283,
        channel: i % 4, band: i % 3, radius: 0.55 + random() ** 2 * 1.95,
        tone: 2 + Math.floor(random() * 6), free: i % 5 === 0,
      });
    }
  }

  function theme(name) {
    const previousView = view;
    view = Object.hasOwn(colors, name) ? name : "discover";
    canvas.dataset.particleView = view;
    ink = colors[view].map(color => Array.from({ length: 21 }, (_, i) =>
      "rgba(" + color.join(",") + "," + i / 20 + ")"
    ));
    if (paused) shape.splice(0, shape.length, ...patterns[view]);
    if (view !== previousView) burst(width * 0.54, height * 0.2, true);
    if (paused) draw(0);
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.55);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(0);
  }

  function burst(x, y, large = false) {
    if (paused || !width) return;
    const count = large ? (small.matches ? 22 : 44) : 15;
    if (sparks.length > 105) sparks = sparks.slice(-105);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const speed = 19 + random() * (large ? 125 : 80);
      const color = i % 4;
      sparks.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: 0.46 + random() * 0.5, color, size: 0.9 + random() * 1.9,
      });
    }
    canvas.dataset.bursts = String(Number(canvas.dataset.bursts || 0) + 1);
  }

  function draw(dt) {
    if (!width || !height || !ink) return;
    context.clearRect(0, 0, width, height);
    const destination = patterns[view];
    shape.forEach((value, i) => { shape[i] = value + (destination[i] - value) * Math.min(1, dt * 3); });
    const base = clock * 0.022;
    for (const point of field) {
      const travel = (point.x + base * (point.band === 1 ? 0.65 : 1)) % 1;
      const wave = travel * 6.1 + shape[2];
      let x = (point.free ? travel : travel * 1.15 - 0.075) * width;
      let y = point.free ? (point.y + 0.014 * Math.sin(point.turn + clock * 0.42)) * height :
        (shape[0] + shape[1] * Math.sin(wave + point.band * 0.37)
          + (point.band - 1) * 0.19 + point.spread * 0.26
          + 0.045 * Math.sin(point.turn + wave * 1.42 + clock * 0.54)) * height;
      if (pointer.active && !paused) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 0 && distance < 100) {
          const push = 19 * (1 - distance / 100) ** 2;
          x += dx / distance * push;
          y += dy / distance * push;
        }
      }
      context.fillStyle = ink[point.channel][point.tone];
      context.fillRect(x, y, point.radius, point.radius);
    }
    if (!paused) {
      for (const spark of sparks) {
        spark.life -= dt;
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        if (spark.life <= 0) continue;
        context.fillStyle = ink[spark.color][Math.min(20, Math.ceil(spark.life * 18))];
        context.fillRect(spark.x, spark.y, spark.size, spark.size);
      }
      sparks = sparks.filter(spark => spark.life > 0);
    }
  }

  function tick(now) {
    frame = 0;
    if (paused || document.hidden) return;
    if (!previous || now - previous >= 28) {
      const dt = previous ? Math.min(0.045, (now - previous) / 1000) : 0.016;
      previous = now;
      clock += dt;
      draw(dt);
    }
    frame = requestAnimationFrame(tick);
  }

  function schedule() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
    canvas.dataset.motion = paused ? "paused" : "playing";
    if (paused || document.hidden) draw(0);
    else frame = requestAnimationFrame(tick);
  }

  document.addEventListener("scent:view", event => theme(event.detail));
  document.addEventListener("scent:result", event => {
    const rect = event.detail.getBoundingClientRect();
    const y = Math.min(height * 0.78, Math.max(height * 0.32, rect.top + 70));
    burst(width * 0.53, y, true);
  });
  document.addEventListener("pointermove", event => {
    pointer.active = event.pointerType !== "touch";
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { pointer.active = false; });
  document.addEventListener("click", event => {
    const item = event.target.closest?.(".family-strip button, .library-sources button, .library-pages button, .result-modes button, #benchmark-case, #open-history");
    if (!item) return;
    const rect = item.getBoundingClientRect();
    burst(rect.left + rect.width / 2, rect.top + rect.height / 2);
  });
  window.addEventListener("resize", resize, { passive: true });
  document.addEventListener("visibilitychange", schedule);
  small.addEventListener("change", () => { build(); draw(0); });
  motion.subscribe(next => { paused = next; if (paused) sparks = []; schedule(); });
  build();
  theme(document.documentElement.dataset.section || location.hash.slice(1));
  resize();
  schedule();
})();

(() => {
  const panel = document.querySelector(".hero-image");
  const canvas = document.getElementById("scent-particles");
  if (!panel || !canvas) return;
  const context = canvas.getContext("2d", { alpha: true });
  if (!context) return;

  const motion = window.scentMotion;
  const narrow = matchMedia("(max-width: 640px)");
  const colors = [[242,209,142], [208,223,142], [252,179,109], [187,216,174]];
  const inks = colors.map(color => Array.from({ length: 17 }, (_, i) => "rgba(" + color.join(",") + "," + i / 16 + ")"));
  const halos = colors.map(color => "rgba(" + color.join(",") + ",0.11)");
  const pointer = { x: 0, y: 0, active: false };
  const points = [];
  let width, height, dpr, transition = 0, clock = 0, frame = 0, previous = 0;
  let visible = false, paused = motion.paused();
  let seed = 1619;

  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function makePoints() {
    seed = 1619;
    const count = narrow.matches ? 1050 : 2250;
    points.length = 0;
    for (let i = 0; i < count; i++) {
      const t = random();
      const radius = (random() - 0.5) * (0.075 + t * 0.26);
      points.push({
        t, radius, phase: random() * Math.PI * 2, x: random(), y: random(),
        size: 0.32 + random() ** 3 * 1.9, light: 0.22 + random() * 0.60,
        layer: Math.floor(random() * colors.length), spark: random() > 0.965,
      });
    }
  }

  function size() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.8);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (paused || !visible) draw();
  }

  function center(t, time) {
    const winding = (t * 2.0 + 0.15) * Math.PI * 2 - time * 0.32;
    return {
      x: 0.68 - 0.13 * t + (0.015 + 0.12 * t) * Math.sin(winding),
      y: 0.85 - 0.76 * t + 0.035 * Math.sin(winding * 0.9) * t,
    };
  }

  function draw() {
    if (!width || !height) return;
    context.clearRect(0, 0, width, height);
    const swell = transition * transition * (3 - 2 * transition);
    for (const point of points) {
      const t = (point.t + clock * 0.028) % 1;
      const origin = center(t, clock);
      const ribbon = point.radius * Math.cos(point.phase + 5.5 * t - clock * 0.65);
      let x = (point.x + (origin.x + ribbon - point.x) * swell) * width;
      let y = (point.y + (origin.y + ribbon * 0.26 - point.y) * swell) * height;
      if (pointer.active && !paused) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 0 && distance < 112) {
          const force = 30 * (1 - distance / 112) ** 2;
          x += dx / distance * force;
          y += dy / distance * force;
        }
      }
      const opacity = point.light * (0.35 + 0.60 * Math.sin(t * Math.PI));
      if (point.spark && !narrow.matches) {
        context.fillStyle = halos[point.layer];
        context.fillRect(x - 2.3, y - 2.3, 5, 5);
      }
      context.fillStyle = inks[point.layer][Math.round(opacity * 16)];
      context.fillRect(x, y, point.size, point.size);
    }
  }

  function tick(now) {
    frame = 0;
    if (paused || !visible || document.hidden) return;
    const dt = previous ? Math.min(0.04, (now - previous) / 1000) : 0.016;
    previous = now;
    clock += dt;
    transition += (1 - transition) * Math.min(1, dt * 2.5);
    draw();
    frame = requestAnimationFrame(tick);
  }

  function schedule() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
    if (!paused && visible && !document.hidden) frame = requestAnimationFrame(tick);
    else draw();
  }

  function displayState() {
    canvas.dataset.motion = paused ? "paused" : "playing";
  }

  makePoints();
  transition = paused ? 1 : 0;
  displayState();
  new ResizeObserver(size).observe(panel);
  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    schedule();
  }).observe(panel);
  document.addEventListener("visibilitychange", schedule);
  narrow.addEventListener("change", () => { makePoints(); draw(); });
  motion.subscribe(next => {
    paused = next;
    if (paused) transition = 1;
    displayState();
    schedule();
  });
  panel.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || event.target.closest("button, a")) {
      pointer.active = false;
      return;
    }
    const rect = canvas.getBoundingClientRect();
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    pointer.active = true;
  });
  panel.addEventListener("pointerleave", () => { pointer.active = false; });
})();


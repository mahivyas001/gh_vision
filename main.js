// ─────────────────────────────────────────────────────────────
//  Ghost Vision — main.js
//  Pipeline: NVG → Motion Trail → Sobel Edge Detection
// ─────────────────────────────────────────────────────────────

'use strict';

// ─── DOM refs ────────────────────────────────────────────────
const outputCanvas  = document.getElementById('output');
const offscreen     = document.getElementById('offscreen');
const sobelCanvas   = document.getElementById('sobel-canvas');
const video         = document.getElementById('video');
const startScreen   = document.getElementById('start-screen');
const startBtn      = document.getElementById('start-btn');
const fpsCounter    = document.getElementById('fps-counter');
const controls      = document.getElementById('controls');

const sliderTrail   = document.getElementById('trail-length');
const sliderEdge    = document.getElementById('edge-intensity');
const sliderNoise   = document.getElementById('noise-amount');
const valTrail      = document.getElementById('trail-val');
const valEdge       = document.getElementById('edge-val');
const valNoise      = document.getElementById('noise-val');

// ─── Contexts ────────────────────────────────────────────────
const outCtx    = outputCanvas.getContext('2d');
const offCtx    = offscreen.getContext('2d');
const sobelCtx  = sobelCanvas.getContext('2d');

// ─── State ───────────────────────────────────────────────────
let running       = false;
let frameBuffer   = [];          // rolling buffer of processed NVG frames
let lastFrameTime = 0;
let frameCount    = 0;
let fpsTime       = performance.now();

// ─── Slider values (live) ────────────────────────────────────
let trailLength    = parseInt(sliderTrail.value);
let edgeIntensity  = parseInt(sliderEdge.value);
let noiseAmount    = parseInt(sliderNoise.value);

// ─── Slider listeners ────────────────────────────────────────
sliderTrail.addEventListener('input', () => {
  trailLength = parseInt(sliderTrail.value);
  valTrail.textContent = trailLength;
  // Trim buffer if needed
  while (frameBuffer.length > trailLength) frameBuffer.shift();
});

sliderEdge.addEventListener('input', () => {
  edgeIntensity = parseInt(sliderEdge.value);
  valEdge.textContent = edgeIntensity;
});

sliderNoise.addEventListener('input', () => {
  noiseAmount = parseInt(sliderNoise.value);
  valNoise.textContent = noiseAmount;
});

// ─── Start button ─────────────────────────────────────────────
startBtn.addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: false,
    });
    video.srcObject = stream;
    video.onloadedmetadata = () => {
      video.play();
      resizeCanvases();
      startScreen.classList.add('hidden');
      fpsCounter.classList.add('visible');
      controls.classList.add('visible');
      running = true;
      requestAnimationFrame(tick);
    };
  } catch (err) {
    startBtn.textContent = 'Camera denied — check permissions';
    console.error('getUserMedia error:', err);
  }
});

// ─── Resize all canvases to match video dimensions ───────────
function resizeCanvases() {
  const w = video.videoWidth;
  const h = video.videoHeight;
  [outputCanvas, offscreen, sobelCanvas].forEach(c => {
    c.width  = w;
    c.height = h;
  });
  // CSS keeps output fullscreen; output canvas will be stretched by CSS
}

window.addEventListener('resize', () => {
  if (running) resizeCanvases();
});

// ─────────────────────────────────────────────────────────────
//  MAIN LOOP
// ─────────────────────────────────────────────────────────────
function tick(now) {
  if (!running) return;
  requestAnimationFrame(tick);

  // Throttle to ~30 fps
  if (now - lastFrameTime < 33) return;
  lastFrameTime = now;

  // FPS counter (update every second)
  frameCount++;
  if (now - fpsTime >= 1000) {
    fpsCounter.textContent = `${frameCount} FPS`;
    frameCount = 0;
    fpsTime = now;
  }

  const w = outputCanvas.width;
  const h = outputCanvas.height;
  if (!w || !h) return;

  // ── Step 1: Grab current video frame ──────────────────────
  offCtx.drawImage(video, 0, 0, w, h);
  const rawData = offCtx.getImageData(0, 0, w, h);

  // ── Step 2: Apply Night Vision (NVG) pass ─────────────────
  const nvgData = applyNVG(rawData, w, h, noiseAmount);

  // ── Step 3: Push into frame buffer ────────────────────────
  frameBuffer.push(nvgData);
  while (frameBuffer.length > trailLength) frameBuffer.shift();

  // ── Step 4: Blend frame buffer (motion trail) ─────────────
  const blended = blendTrail(frameBuffer, w, h);

  // ── Step 5: Sobel edge detection on NVG frame ─────────────
  const edges = sobelPass(nvgData, w, h);

  // ── Step 6: Composite edges onto blended trail ────────────
  const final = compositeEdges(blended, edges, w, h, edgeIntensity);

  // ── Step 7: Apply vignette ────────────────────────────────
  applyVignette(final, w, h);

  // ── Step 8: Write to output canvas ────────────────────────
  outCtx.putImageData(final, 0, 0);
}

// ─────────────────────────────────────────────────────────────
//  EFFECT 1 — Night Vision (NVG)
//  Grayscale → green tint → phosphor noise
// ─────────────────────────────────────────────────────────────
function applyNVG(imageData, w, h, noisePct) {
  const src  = imageData.data;
  const out  = new Uint8ClampedArray(src.length);
  const noiseMax = (noisePct / 100) * 30; // 0–30 range

  for (let i = 0; i < src.length; i += 4) {
    // Grayscale (luminance)
    const r = src[i];
    const g = src[i + 1];
    const b = src[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    // Noise
    const noise = (Math.random() - 0.5) * 2 * noiseMax;

    // Green tint: suppress R and B, boost G
    out[i]     = Math.max(0, (lum * 0.15) + noise);       // R — very suppressed
    out[i + 1] = Math.min(255, (lum * 1.1) + noise + 10); // G — boosted
    out[i + 2] = Math.max(0, (lum * 0.10) + noise);       // B — very suppressed
    out[i + 3] = 255;
  }

  return new ImageData(out, w, h);
}

// ─────────────────────────────────────────────────────────────
//  EFFECT 2 — Motion Trail (Exponential Decay Blend)
//  Newest = 100%, each older frame * 0.75
// ─────────────────────────────────────────────────────────────
function blendTrail(buffer, w, h) {
  const len    = buffer.length;
  const result = new Uint8ClampedArray(w * h * 4);

  // Pre-compute weights (exponential decay, newest = highest weight)
  // buffer[len-1] is newest
  const weights = [];
  let totalWeight = 0;
  for (let f = 0; f < len; f++) {
    // f=0 is oldest → weight 0.75^(len-1-f) ... f=len-1 is newest → 1.0
    const age = len - 1 - f;
    const w_f = Math.pow(0.75, age);
    weights.push(w_f);
    totalWeight += w_f;
  }

  // Normalize and accumulate
  for (let f = 0; f < len; f++) {
    const frame = buffer[f].data;
    const wNorm = weights[f] / totalWeight;
    for (let i = 0; i < result.length; i += 4) {
      result[i]     += frame[i]     * wNorm;
      result[i + 1] += frame[i + 1] * wNorm;
      result[i + 2] += frame[i + 2] * wNorm;
      result[i + 3]  = 255;
    }
  }

  return new ImageData(result, w, h);
}

// ─────────────────────────────────────────────────────────────
//  EFFECT 3 — Sobel Edge Detection
//  Returns a grayscale ImageData of edge magnitudes
// ─────────────────────────────────────────────────────────────
const Kx = [-1, 0, 1, -2, 0, 2, -1, 0, 1]; // horizontal
const Ky = [-1, -2, -1, 0, 0, 0, 1, 2, 1];  // vertical

function sobelPass(nvgData, w, h) {
  const src = nvgData.data;
  const out = new Uint8ClampedArray(w * h * 4);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let gx = 0, gy = 0;

      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const px  = ((y + ky) * w + (x + kx)) * 4;
          // Use green channel (it's our dominant NVG channel)
          const val = src[px + 1];
          const ki  = (ky + 1) * 3 + (kx + 1);
          gx += Kx[ki] * val;
          gy += Ky[ki] * val;
        }
      }

      const mag = Math.min(255, Math.sqrt(gx * gx + gy * gy));
      const pi  = (y * w + x) * 4;
      out[pi]     = mag;
      out[pi + 1] = mag;
      out[pi + 2] = mag;
      out[pi + 3] = 255;
    }
  }

  return new ImageData(out, w, h);
}

// ─────────────────────────────────────────────────────────────
//  COMPOSITE — Overlay edges onto blended trail
//  Edges rendered as bright green/white
// ─────────────────────────────────────────────────────────────
function compositeEdges(blended, edges, w, h, intensityPct) {
  const bd  = blended.data;
  const ed  = edges.data;
  const out = new Uint8ClampedArray(bd.length);
  const strength = intensityPct / 100;

  for (let i = 0; i < out.length; i += 4) {
    const edgeMag = ed[i] / 255; // 0–1
    const e = edgeMag * strength;

    // Edge colour: white core fading to bright green
    const eR = e * 200;
    const eG = e * 255;
    const eB = e * 120;

    out[i]     = Math.min(255, bd[i]     + eR);
    out[i + 1] = Math.min(255, bd[i + 1] + eG);
    out[i + 2] = Math.min(255, bd[i + 2] + eB);
    out[i + 3] = 255;
  }

  return new ImageData(out, w, h);
}

// ─────────────────────────────────────────────────────────────
//  VIGNETTE — Circular darkening toward edges
//  Modifies ImageData in place
// ─────────────────────────────────────────────────────────────
function applyVignette(imageData, w, h) {
  const d  = imageData.data;
  const cx = w / 2;
  const cy = h / 2;
  const maxDist = Math.sqrt(cx * cx + cy * cy);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx   = x - cx;
      const dy   = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Smooth falloff: 0 = center (no darkening), 1 = edge (heavy darkening)
      const t = dist / maxDist;
      // Soft cubic: no darkening until 50% out, then falls to 0.3 at edges
      const factor = t < 0.5
        ? 1.0
        : 1.0 - Math.pow((t - 0.5) / 0.5, 1.8) * 0.7;

      const i = (y * w + x) * 4;
      d[i]     = d[i]     * factor;
      d[i + 1] = d[i + 1] * factor;
      d[i + 2] = d[i + 2] * factor;
    }
  }
}
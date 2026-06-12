# 👁 Ghost Vision

A fullscreen webcam filter with real-time night vision, motion trails, and edge detection — all in vanilla HTML/CSS/JS.

---

## Project Structure

```
ghost-vision/
├── index.html   — markup + canvas setup
├── style.css    — dark NVG-themed UI
├── main.js      — entire effects pipeline
└── README.md
```

---

## How to Run

Just open `index.html` in a browser. No build step, no npm, no server needed.

> Chrome/Edge give the smoothest performance. Firefox works fine too.  
> Safari may require enabling camera permissions in System Settings.

---

## Effects Pipeline (in order)

```
video frame
    ↓
[1] NVG pass        — grayscale → green tint → phosphor noise
    ↓
[2] Frame buffer    — rolling buffer of last N NVG frames
    ↓
[3] Trail blend     — exponential decay blend (newest = 100%, decays by 0.75x per frame)
    ↓
[4] Sobel pass      — edge detection on current NVG frame
    ↓
[5] Composite       — edges overlaid in bright green/white onto blended trail
    ↓
[6] Vignette        — circular darkening at edges
    ↓
output canvas
```

---

## Controls

| Slider | Range | What it does |
|---|---|---|
| Trail Length | 5–30 frames | How many past frames feed into the motion trail |
| Edge Intensity | 0–100 | How bright/visible the Sobel edge overlay is |
| Noise Amount | 0–100 | Phosphor grain intensity on the NVG pass |

---

## Performance Notes

- Runs at 30fps via `requestAnimationFrame` with a 33ms gate
- All pixel work done with `Uint8ClampedArray` and `ImageData` — no CSS filters
- Sobel runs on the NVG'd frame (not raw), so edges are always green-tinted
- Frame buffer stores full `ImageData` objects — high trail lengths use more memory

---

## Possible Extensions

- [ ] Add a colour mode toggle (amber NVG, red FLIR, blue thermal)
- [ ] Record output to a `.webm` using `MediaRecorder` + canvas stream
- [ ] Add a scanline density slider to control the CSS overlay
- [ ] Replace the Sobel pass with a Laplacian-of-Gaussian for sharper edges
- [ ] Use an `OffscreenCanvas` + Web Worker for the Sobel pass to free up the main thread
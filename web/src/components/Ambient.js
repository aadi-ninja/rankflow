"use client";

// The light behind the glass. It takes the strongest colours of a picture on the
// page, like the light behind a TV. They are painted once into a tiny canvas,
// always with the same brightness, so text stays readable and scrolling is free.
import { useEffect, useRef, useSyncExternalStore } from "react";

let picture = null;
const listeners = new Set();
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };

/** Lights the room with this picture while the page is open. */
export function useAmbient(active, url) {
  useEffect(() => {
    if (!active || !url || url === picture) return;
    picture = url;
    listeners.forEach((l) => l());
  }, [active, url]);
}

const BINS = 18;
const GOLD = [62, 35]; // for pictures without any strong colour

/** Hue and strength of a pixel, in OKLCH like in CSS. */
function colourOf(r, g, b) {
  const [R, G, B] = [r, g, b].map((v) => (v <= 10 ? v / 3295 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122 * R + 0.5363 * G + 0.0515 * B);
  const m = Math.cbrt(0.2119 * R + 0.6807 * G + 0.1074 * B);
  const s = Math.cbrt(0.0883 * R + 0.2817 * G + 0.63 * B);
  const x = 1.978 * l - 2.4286 * m + 0.4506 * s;
  const y = 0.0259 * l + 0.7828 * m - 0.8087 * s;
  return { hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, strength: Math.hypot(x, y) };
}

/** Up to three different hues, the strongest first. */
function huesOf(image) {
  const canvas = document.createElement("canvas");
  canvas.width = 27;
  canvas.height = 36;
  const draw = canvas.getContext("2d", { willReadFrequently: true });
  const { naturalWidth: w, naturalHeight: h } = image;
  // Pictures of Shorts have black bars on both sides and a title at the top
  const wide = Math.min(w, (h * 9) / 16);
  draw.drawImage(image, (w - wide) / 2, h * 0.18, wide, h * 0.64, 0, 0, canvas.width, canvas.height);
  const { data } = draw.getImageData(0, 0, canvas.width, canvas.height);
  const bins = new Array(BINS).fill(0);
  for (let i = 0; i < data.length; i += 4) {
    const { hue, strength } = colourOf(data[i], data[i + 1], data[i + 2]);
    if (strength > 0.045) bins[Math.floor((hue / 360) * BINS) % BINS] += strength;
  }
  const found = [];
  for (const [bin, weight] of [...bins.entries()].sort((a, b) => b[1] - a[1])) {
    const hue = ((bin + 0.5) / BINS) * 360;
    const apart = found.every((f) => Math.min(Math.abs(f - hue), 360 - Math.abs(f - hue)) >= 45);
    if (weight > 0.6 && apart && found.length < 3) found.push(hue);
  }
  if (!found.length) return GOLD;
  return found.length === 1 ? [found[0], (found[0] + 330) % 360] : found;
}

// Dark yellow looks like mud, so it becomes amber
const clean = (hue) => (hue > 68 && hue < 122 ? 58 : hue);

function paint(canvas, hues) {
  const draw = canvas.getContext("2d");
  const { width: w, height: h } = canvas;
  draw.clearRect(0, 0, w, h);
  const [a, b = a, c = a] = hues.map(clean);
  // where, how wide, how strong
  for (const [hue, x, y, size, light, strong] of [[a, 0.8, -0.05, 0.85, 0.5, 0.15], [b, 0.1, 0.3, 0.6, 0.44, 0.13], [c, 0.72, 1.05, 0.62, 0.42, 0.13], [a, 0.2, 1.1, 0.5, 0.38, 0.11]]) {
    const glow = draw.createRadialGradient(x * w, y * h, 0, x * w, y * h, size * w);
    for (let i = 0; i <= 8; i++) glow.addColorStop(i / 8, `oklch(${light} ${strong} ${hue} / ${(0.9 * (1 - i / 8) ** 1.8).toFixed(3)})`);
    draw.fillStyle = glow;
    draw.fillRect(0, 0, w, h);
  }
}

export default function Ambient() {
  const url = useSyncExternalStore(subscribe, () => picture, () => null);
  const layers = useRef([]);
  const front = useRef(0);

  useEffect(() => {
    if (!url) return;
    let old = false;
    const image = new Image();
    image.onload = () => {
      if (old) return;
      const back = 1 - front.current;
      paint(layers.current[back], huesOf(image));
      layers.current[back].style.opacity = 1;
      layers.current[front.current].style.opacity = 0;
      front.current = back;
    };
    // From our own address, because the colours of other websites' pictures cannot be read
    image.src = url.startsWith("http") ? `/api/thumbnail?url=${encodeURIComponent(url)}` : url;
    return () => { old = true; };
  }, [url]);

  return (
    <div className="ambient" aria-hidden="true">
      {[0, 1].map((i) => <canvas key={i} ref={(el) => { layers.current[i] = el; }} width={160} height={100} />)}
    </div>
  );
}

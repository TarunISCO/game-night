import { FOUR_COLOR_SUITS, SUIT_COLOR, SUIT_SYMBOL, rankLabel, type Card } from './cards';
import type { ChipSpec } from './demo';

/** Procedural placeholder art (until reviewed AI art lands). All canvases are cached. */
const cache = new Map<string, HTMLCanvasElement>();
function cached(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) {
    c = make();
    cache.set(key, c);
  }
  return c;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export const CARD_W = 250;
export const CARD_H = 350;
const FONT = '"Inter", "Segoe UI", system-ui, sans-serif';

export function cardFace(card: Card, fourColorDeck = false): HTMLCanvasElement {
  const color = (fourColorDeck ? FOUR_COLOR_SUITS : SUIT_COLOR)[card.suit];
  return cached(`face-${card.rank}${card.suit}-${color}`, () => {
    const [c, ctx] = canvas(CARD_W, CARD_H);
    const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#eef0f4');
    roundRect(ctx, 2, 2, CARD_W - 4, CARD_H - 4, 22);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const sym = SUIT_SYMBOL[card.suit];
    const label = rankLabel(card.rank);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = `800 ${label.length > 1 ? 66 : 78}px ${FONT}`;
    ctx.fillText(label, 50, 58);
    ctx.font = `64px ${FONT}`;
    ctx.fillText(sym, 50, 124);

    ctx.font = `170px ${FONT}`;
    ctx.globalAlpha = 0.92;
    ctx.fillText(sym, CARD_W / 2 + 22, CARD_H / 2 + 50);
    ctx.globalAlpha = 1;
    return c;
  });
}

export function cardBack(): HTMLCanvasElement {
  return cached('back', () => {
    const [c, ctx] = canvas(CARD_W, CARD_H);
    roundRect(ctx, 2, 2, CARD_W - 4, CARD_H - 4, 22);
    ctx.fillStyle = '#f4f1ea';
    ctx.fill();
    roundRect(ctx, 16, 16, CARD_W - 32, CARD_H - 32, 14);
    const g = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
    g.addColorStop(0, '#7f1d1d');
    g.addColorStop(1, '#3b0a0a');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,215,160,0.22)';
    ctx.lineWidth = 3;
    for (let i = -CARD_H; i < CARD_W + CARD_H; i += 22) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - CARD_H, CARD_H);
      ctx.moveTo(i - CARD_H, 0);
      ctx.lineTo(i, CARD_H);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,215,160,0.7)';
    ctx.lineWidth = 4;
    roundRect(ctx, 30, 30, CARD_W - 60, CARD_H - 60, 10);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,215,160,0.9)';
    ctx.font = `800 54px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GN', CARD_W / 2, CARD_H / 2);
    return c;
  });
}

export function chipTop(spec: ChipSpec, size = 128): HTMLCanvasElement {
  return cached(`chip-${spec.value}-${size}`, () => {
    const [c, ctx] = canvas(size, size);
    const r = size / 2;
    ctx.translate(r, r);
    ctx.beginPath();
    ctx.arc(0, 0, r - 1, 0, Math.PI * 2);
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.fillStyle = spec.edge;
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      ctx.fillRect(-r * 0.12, -r + 1, r * 0.24, r * 0.26);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = spec.edge;
    ctx.setLineDash([r * 0.12, r * 0.1]);
    ctx.lineWidth = r * 0.06;
    ctx.stroke();
    ctx.setLineDash([]);
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
    g.addColorStop(0, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.beginPath();
    ctx.arc(0, 0, r - 1, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = spec.edge;
    ctx.font = `800 ${r * 0.5}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.value >= 1000 ? `${spec.value / 1000}K` : String(spec.value), 0, 2);
    return c;
  });
}

export function avatar(name: string, hue: number, size = 160): HTMLCanvasElement {
  return cached(`avatar-${name}-${hue}-${size}`, () => {
    const [c, ctx] = canvas(size, size);
    const r = size / 2;
    const g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, `hsl(${hue} 80% 62%)`);
    g.addColorStop(1, `hsl(${(hue + 40) % 360} 70% 38%)`);
    ctx.beginPath();
    ctx.arc(r, r, r - 2, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.font = `800 ${r * 0.8}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 1).toUpperCase(), r, r + r * 0.05);
    return c;
  });
}

/** Felt surface: radial light falloff, subtle fibre noise, betting line and logo. */
export function feltTexture(w: number, h: number, withLine = true): HTMLCanvasElement {
  return cached(`felt-${w}x${h}-${withLine}`, () => {
    const [c, ctx] = canvas(w, h);
    const g = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h / 2, Math.max(w, h) * 0.6);
    g.addColorStop(0, '#22966b');
    g.addColorStop(0.55, '#136447');
    g.addColorStop(1, '#073525');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * 14;
      d[i] = d[i]! + n;
      d[i + 1] = d[i + 1]! + n;
      d[i + 2] = d[i + 2]! + n;
    }
    ctx.putImageData(img, 0, 0);

    if (withLine) {
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.lineWidth = Math.max(2, w * 0.003);
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w * 0.36, h * 0.33, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.font = `900 ${Math.round(Math.min(w, h) * 0.075)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = `${Math.round(Math.min(w, h) * 0.02)}px`;
    ctx.fillText('GAME NIGHT', w / 2, h * (w > h ? 0.8 : 0.76));
    return c;
  });
}

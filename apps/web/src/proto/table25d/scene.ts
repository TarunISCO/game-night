import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import gsap from 'gsap';
import { avatar, cardBack, cardFace, chipTop, feltTexture } from '../shared/art';
import { chipsFor, fmt, HERO, seatAngle, SEAT_COUNT, type DemoHand } from '../shared/demo';
import { boardTiming, dealOrder, T } from '../shared/timeline';

interface Layout {
  W: number;
  H: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  srx: number;
  sry: number;
  portrait: boolean;
}

const makeLayout = (portrait: boolean): Layout =>
  portrait
    ? { W: 900, H: 1500, cx: 450, cy: 730, rx: 320, ry: 540, srx: 370, sry: 620, portrait }
    : { W: 1600, H: 900, cx: 800, cy: 440, rx: 600, ry: 270, srx: 690, sry: 350, portrait };

const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
const RES = 1.5;

type P = { x: number; y: number };
const lerp = (a: P, b: P, f: number): P => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });

const texCache = new Map<HTMLCanvasElement, Texture>();
const tex = (c: HTMLCanvasElement) => {
  let t = texCache.get(c);
  if (!t) {
    t = Texture.from(c);
    texCache.set(c, t);
  }
  return t;
};

function ellipsePath(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

/** Bakes the whole table (shadow, leather rail with thickness, gold trim, felt) into one bitmap. */
function drawTable(L: Layout): HTMLCanvasElement {
  const rail = 58;
  const pad = 110;
  const depth = L.portrait ? 0 : 22;
  const w = (L.rx + rail + pad) * 2;
  const h = (L.ry + rail + pad) * 2;
  const c = document.createElement('canvas');
  c.width = w * RES;
  c.height = h * RES;
  const ctx = c.getContext('2d')!;
  ctx.scale(RES, RES);
  const cx = w / 2;
  const cy = h / 2;
  const orx = L.rx + rail;
  const ory = L.ry + rail * (L.portrait ? 1 : 0.8);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 80;
  ctx.shadowOffsetY = 40;
  ellipsePath(ctx, cx, cy + depth, orx, ory);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();

  ellipsePath(ctx, cx, cy + depth, orx, ory);
  ctx.fillStyle = '#0e0806';
  ctx.fill();

  const leather = ctx.createRadialGradient(cx, cy - ory * 0.7, 0, cx, cy, Math.max(orx, ory) * 1.1);
  leather.addColorStop(0, '#5a3b2b');
  leather.addColorStop(0.6, '#2b1a12');
  leather.addColorStop(1, '#150c08');
  ellipsePath(ctx, cx, cy, orx, ory);
  ctx.fillStyle = leather;
  ctx.fill();

  const gloss = ctx.createLinearGradient(0, cy - ory, 0, cy + ory);
  gloss.addColorStop(0, 'rgba(255,230,200,0.35)');
  gloss.addColorStop(0.5, 'rgba(255,230,200,0.04)');
  gloss.addColorStop(1, 'rgba(255,230,200,0.12)');
  ellipsePath(ctx, cx, cy, orx - 8, ory - 8);
  ctx.lineWidth = 4;
  ctx.strokeStyle = gloss;
  ctx.stroke();

  const gold = ctx.createLinearGradient(0, cy - L.ry, 0, cy + L.ry);
  gold.addColorStop(0, '#f6d58e');
  gold.addColorStop(0.5, '#a8772f');
  gold.addColorStop(1, '#e8c070');
  ellipsePath(ctx, cx, cy, L.rx + 9, L.ry + 9);
  ctx.lineWidth = 7;
  ctx.strokeStyle = gold;
  ctx.stroke();

  ctx.save();
  ellipsePath(ctx, cx, cy, L.rx, L.ry);
  ctx.clip();
  ctx.drawImage(feltTexture(L.rx * 2, L.ry * 2), cx - L.rx, cy - L.ry);
  for (let i = 0; i < 16; i++) {
    ellipsePath(ctx, cx, cy, L.rx - i * 2.5, L.ry - i * 2.5);
    ctx.lineWidth = 3;
    ctx.strokeStyle = `rgba(0,0,0,${0.32 * (1 - i / 16)})`;
    ctx.stroke();
  }
  ctx.restore();
  return c;
}

export class Scene25D {
  private app = new Application();
  private world = new Container();
  private ready: Promise<void>;
  private destroyed = false;
  private layout = makeLayout(false);
  private hand?: DemoHand;
  private tl?: gsap.core.Timeline;
  private ro?: ResizeObserver;
  private timerRing?: Graphics;

  constructor(private host: HTMLElement) {
    this.ready = this.app
      .init({
        resizeTo: host,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio, 2),
      })
      .then(() => {
        if (this.destroyed) return;
        host.appendChild(this.app.canvas);
        this.app.stage.addChild(this.world);
        this.app.ticker.add(() => this.drawTimer());
        this.ro = new ResizeObserver(() => this.onResize());
        this.ro.observe(host);
      });
  }

  async deal(hand: DemoHand) {
    await this.ready;
    if (this.destroyed) return;
    this.hand = hand;
    this.build(true);
  }

  destroy() {
    this.destroyed = true;
    void this.ready.then(() => {
      this.tl?.kill();
      this.ro?.disconnect();
      this.app.destroy(true, { children: true });
    });
  }

  private isPortrait() {
    return this.host.clientHeight > this.host.clientWidth * 1.05;
  }

  private onResize() {
    this.app.resize();
    if (this.hand && this.isPortrait() !== this.layout.portrait) this.build(false);
    else this.fit();
  }

  private fit() {
    const { width, height } = this.app.screen;
    const L = this.layout;
    const s = Math.min(width / L.W, height / L.H);
    this.world.scale.set(s);
    this.world.position.set((width - L.W * s) / 2, (height - L.H * s) / 2);
  }

  /** Fake perspective: things further "back" (top of screen) are drawn smaller. */
  private depth(y: number) {
    const L = this.layout;
    if (L.portrait) return 1;
    return 0.82 + (0.26 * (y - (L.cy - L.sry))) / (2 * L.sry);
  }

  private seatPos(i: number): P {
    const L = this.layout;
    const a = seatAngle(i);
    return { x: L.cx + L.srx * Math.cos(a), y: L.cy + L.sry * Math.sin(a) };
  }

  private text(str: string, size: number, color: number, weight = '700') {
    const t = new Text({
      text: str,
      style: { fontFamily: FONT, fontSize: size, fontWeight: weight as '700', fill: color },
      resolution: 2,
    });
    t.anchor.set(0.5);
    return t;
  }

  private chipStack(amount: number, size: number) {
    const c = new Container();
    chipsFor(amount, 7).forEach((spec, i) => {
      const s = new Sprite(tex(chipTop(spec)));
      s.anchor.set(0.5);
      s.width = s.height = size;
      s.y = -i * size * 0.14;
      const rim = new Graphics()
        .ellipse(0, s.y + size * 0.08, size / 2, size / 2)
        .fill({ color: 0x000000, alpha: 0.35 });
      c.addChild(rim, s);
    });
    return c;
  }

  private build(animate: boolean) {
    const hand = this.hand!;
    this.tl?.kill();
    this.world.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.layout = makeLayout(this.isPortrait());
    this.fit();
    const L = this.layout;
    const center: P = { x: L.cx, y: L.cy };

    const table = new Sprite(tex(drawTable(L)));
    table.anchor.set(0.5);
    table.scale.set(1 / RES);
    table.position.set(L.cx, L.cy);
    this.world.addChild(table);

    const deck: P = { x: L.cx, y: L.cy - L.ry * 0.62 };
    const deckPile = new Container();
    for (let i = 0; i < 3; i++) {
      const b = new Sprite(tex(cardBack()));
      b.anchor.set(0.5);
      b.scale.set(48 / b.texture.width);
      b.rotation = Math.PI / 2;
      b.position.set(deck.x, deck.y - i * 2);
      deckPile.addChild(b);
    }
    deckPile.scale.set(this.depth(deck.y));
    deckPile.pivot.set(deck.x, deck.y);
    deckPile.position.set(deck.x, deck.y);

    const cardLayer = new Container();
    const chipLayer = new Container();
    const seatLayer = new Container();
    this.world.addChild(deckPile, chipLayer, seatLayer, cardLayer);

    const tl = gsap.timeline();
    this.tl = tl;

    // Seats
    hand.seats.forEach((seat, i) => {
      const p = this.seatPos(i);
      const c = new Container();
      c.position.set(p.x, p.y);
      c.scale.set(this.depth(p.y) * (L.portrait ? 1.25 : 1));
      const glow = new Graphics().circle(0, 0, 50).fill({ color: 0x000000, alpha: 0.45 });
      const av = new Sprite(tex(avatar(seat.name, seat.hue)));
      av.anchor.set(0.5);
      av.width = av.height = 84;
      const plate = new Graphics()
        .roundRect(-66, 40, 132, 50, 12)
        .fill({ color: 0x0a0c10, alpha: 0.88 })
        .stroke({ width: 1.5, color: 0xffffff, alpha: 0.12 });
      const name = this.text(seat.name, 17, 0xe8ecf3);
      name.y = 56;
      const stack = this.text(fmt(seat.stack - seat.bet), 17, 0xf5c66a, '800');
      stack.y = 77;
      c.addChild(glow, av, plate, name, stack);
      if (i === hand.active) {
        this.timerRing = new Graphics();
        c.addChildAt(this.timerRing, 1);
      }
      seatLayer.addChild(c);
      if (animate) tl.from(c, { alpha: 0, duration: 0.3 }, i * 0.03);
    });

    // Dealer button
    {
      const sp = this.seatPos(hand.dealer);
      const base = lerp(sp, center, 0.3);
      const len = Math.hypot(center.x - sp.x, center.y - sp.y);
      const perp = { x: -(center.y - sp.y) / len, y: (center.x - sp.x) / len };
      const btn = new Container();
      btn.addChild(
        new Graphics().circle(0, 3, 17).fill({ color: 0x000000, alpha: 0.4 }),
        new Graphics().circle(0, 0, 17).fill(0xf3f4f6).stroke({ width: 2, color: 0xc9ccd3 }),
        this.text('D', 17, 0x111111, '900'),
      );
      btn.position.set(base.x + perp.x * 58, base.y + perp.y * 58);
      btn.scale.set(this.depth(btn.y));
      chipLayer.addChild(btn);
    }

    // Hole cards
    const faceDown = tex(cardBack());
    for (const [seatIdx, k, order] of dealOrder(hand.dealer, SEAT_COUNT)) {
      const seat = hand.seats[seatIdx]!;
      const sp = this.seatPos(seatIdx);
      const isHero = seatIdx === HERO;
      const target = isHero
        ? { x: sp.x + (k === 0 ? -34 : 34) + 120, y: sp.y - 30 }
        : lerp(sp, center, 0.26);
      if (!isHero) target.x += k === 0 ? -14 : 14;
      const width = (isHero ? 96 : 52) * this.depth(target.y);
      const s = new Sprite(faceDown);
      s.anchor.set(0.5);
      const scale = width / faceDown.width;
      s.scale.set(scale * 0.6);
      s.position.set(deck.x, deck.y);
      s.rotation = Math.random() * 2 - 1;
      s.alpha = 0;
      cardLayer.addChild(s);
      const at = T.dealStart + order * T.dealStagger;
      tl.set(s, { alpha: 1 }, at);
      tl.to(
        s,
        {
          x: target.x,
          y: target.y,
          rotation: k === 0 ? -0.09 : 0.09,
          duration: T.dealDuration,
          ease: 'power3.out',
        },
        at,
      );
      tl.to(s.scale, { x: scale, y: scale, duration: T.dealDuration, ease: 'power3.out' }, at);
      if (isHero) this.flip(tl, s, tex(cardFace(seat.cards[k])), scale, T.heroFlip + k * 0.12);
    }

    // Bets -> pot
    const potPos: P = { x: L.cx, y: L.cy + (L.portrait ? 150 : 95) };
    const potStack = this.chipStack(hand.pot, 40);
    potStack.position.set(potPos.x - 40, potPos.y);
    const potLabel = this.text('Pot 0', 22, 0xf5c66a, '800');
    potLabel.position.set(potPos.x + 30, potPos.y - 4);
    chipLayer.addChild(potStack, potLabel);
    const startPot = hand.pot - hand.seats.reduce((a, s) => a + s.bet, 0);
    const counter = { v: Math.max(0, startPot) };
    potLabel.text = `Pot ${fmt(counter.v)}`;
    potStack.alpha = 0;
    tl.to(potStack, { alpha: 1, duration: 0.2 }, T.collectStart + T.collectDuration - 0.1);
    tl.to(
      counter,
      {
        v: hand.pot,
        duration: 0.6,
        ease: 'power2.out',
        onUpdate: () => (potLabel.text = `Pot ${fmt(Math.round(counter.v))}`),
      },
      T.collectStart + T.collectDuration - 0.1,
    );

    hand.seats.forEach((seat, i) => {
      if (!seat.bet) return;
      const sp = this.seatPos(i);
      const bp = lerp(sp, center, i === HERO ? 0.5 : 0.46);
      const stack = this.chipStack(seat.bet, 30);
      const label = this.text(fmt(seat.bet), 15, 0xffffff, '800');
      label.position.set(28, -4);
      const g = new Container();
      g.addChild(stack, label);
      g.position.set(sp.x, sp.y);
      g.scale.set(this.depth(bp.y));
      g.alpha = 0;
      chipLayer.addChild(g);
      tl.to(
        g,
        { alpha: 1, x: bp.x, y: bp.y, duration: T.betsDuration, ease: 'power2.out' },
        T.betsStart + i * 0.05,
      );
      tl.to(label, { alpha: 0, duration: 0.15 }, T.collectStart);
      tl.to(
        g,
        { x: potPos.x - 40, y: potPos.y, duration: T.collectDuration, ease: 'power2.in' },
        T.collectStart,
      );
      tl.set(g, { alpha: 0 }, T.collectStart + T.collectDuration);
    });

    // Board
    const bw = L.portrait ? 72 : 84;
    const gap = bw + (L.portrait ? 8 : 10);
    const by = L.cy - (L.portrait ? 20 : 12);
    hand.board.forEach((card, i) => {
      const { land, flip } = boardTiming(i);
      const s = new Sprite(faceDown);
      s.anchor.set(0.5);
      const scale = (bw * this.depth(by)) / faceDown.width;
      s.scale.set(scale * 0.6);
      s.position.set(deck.x, deck.y);
      s.alpha = 0;
      cardLayer.addChild(s);
      tl.set(s, { alpha: 1 }, land);
      tl.to(
        s,
        { x: L.cx + (i - 2) * gap, y: by, rotation: 0, duration: 0.38, ease: 'power3.out' },
        land,
      );
      tl.to(s.scale, { x: scale, y: scale, duration: 0.38, ease: 'power3.out' }, land);
      this.flip(tl, s, tex(cardFace(card)), scale, flip);
    });

    if (!animate) tl.timeScale(400);
  }

  /** Card flip: squash X to 0, swap texture at the midpoint, expand back, with a small lift. */
  private flip(tl: gsap.core.Timeline, s: Sprite, face: Texture, scale: number, at: number) {
    const proxy = { p: 0 };
    let baseY = 0;
    tl.to(
      proxy,
      {
        p: 1,
        duration: T.flipDuration,
        ease: 'power1.inOut',
        onStart: () => {
          baseY = s.y;
        },
        onUpdate: () => {
          s.scale.x = Math.abs(Math.cos(Math.PI * proxy.p)) * scale;
          s.scale.y = scale * (1 + 0.08 * Math.sin(Math.PI * proxy.p));
          s.y = baseY - 10 * Math.sin(Math.PI * proxy.p);
          if (proxy.p >= 0.5) s.texture = face;
        },
      },
      at,
    );
  }

  private drawTimer() {
    const g = this.timerRing;
    if (!g || g.destroyed) return;
    const p = 1 - ((performance.now() / 1000) % 20) / 20;
    const color = p > 0.5 ? 0x34d399 : p > 0.2 ? 0xfbbf24 : 0xf87171;
    g.clear()
      .arc(0, 0, 49, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p)
      .stroke({ width: 6, color, cap: 'round' });
  }
}

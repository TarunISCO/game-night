import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import type { PokerCardAnimation, PokerChipMotion } from '@game-night/game-poker';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { avatar, cardBack, cardFace, chipTop, feltTexture } from './art';
import type { Card } from './cards';
import {
  chipsFor,
  stackColumns,
  fmt,
  HERO,
  newDemoHand,
  seatAngle,
  SEAT_COUNT,
  type ChipSpec,
  type DemoHand,
} from './demo';
import { boardTiming, clamp01, dealOrder, easeInOutCubic, easeOutCubic, T } from './timeline';

type V3 = [number, number, number];
interface Dims {
  rx: number;
  rz: number;
  srx: number;
  srz: number;
  portrait: boolean;
}
const FELT_Y = 0.1;

const dimsFor = (portrait: boolean): Dims =>
  portrait
    ? { rx: 2.3, rz: 3.9, srx: 2.75, srz: 4.45, portrait }
    : { rx: 4.2, rz: 2.3, srx: 4.75, srz: 2.85, portrait };

const seatPos = (d: Dims, i: number): V3 => {
  const a = seatAngle(i);
  return [d.srx * Math.cos(a), FELT_Y, d.srz * Math.sin(a)];
};
const lerp3 = (a: V3, b: V3, f: number): V3 => [
  a[0] + (b[0] - a[0]) * f,
  a[1] + (b[1] - a[1]) * f,
  a[2] + (b[2] - a[2]) * f,
];

const matCache = new Map<HTMLCanvasElement, THREE.MeshStandardMaterial>();
function canvasMat(c: HTMLCanvasElement, opts: THREE.MeshStandardMaterialParameters = {}) {
  let m = matCache.get(c);
  if (!m) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, alphaTest: 0.5, ...opts });
    matCache.set(c, m);
  }
  return m;
}

function ellipseShape(rx: number, ry: number) {
  const s = new THREE.Shape();
  s.absellipse(0, 0, rx, ry, 0, Math.PI * 2, false, 0);
  return s;
}
function ringShape(outerX: number, outerY: number, innerX: number, innerY: number) {
  const s = ellipseShape(outerX, outerY);
  const hole = new THREE.Path();
  hole.absellipse(0, 0, innerX, innerY, 0, Math.PI * 2, true, 0);
  s.holes.push(hole);
  return s;
}

/** Shared per-hand clock so every animated piece follows the same timeline. */
const ClockCtx = createContext<{ current: number | null }>({ current: null });
function useHandTime() {
  const t0 = useContext(ClockCtx);
  return (elapsed: number) => {
    if (t0.current === null) t0.current = elapsed;
    return elapsed - t0.current;
  };
}

export default function Table3D({ dealId }: { dealId: number }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- dealId intentionally triggers a fresh hand
  const hand = useMemo(() => newDemoHand(), [dealId]);
  const overlayRef = useRef<HTMLDivElement>(null);
  return (
    <TableCanvas scene={<World key={dealId} hand={hand} overlay={overlayRef} />}>
      <div className="overlay3d" ref={overlayRef} key={dealId}>
        {hand.seats.map((seat, i) => (
          <div key={`seat${i}`} data-anchor={`seat${i}`}>
            <div className={`seat3d${i === hand.active ? ' active' : ''}`}>
              <div
                className="avatar"
                style={{
                  backgroundImage: `url(${avatar(seat.name, seat.hue).toDataURL()})`,
                  backgroundSize: 'cover',
                }}
              />
              <div className="plate">
                <div className="name">{seat.name}</div>
                <div className="stack">{fmt(seat.stack - seat.bet)}</div>
              </div>
            </div>
          </div>
        ))}
        {hand.seats.map((seat, i) =>
          seat.bet ? (
            <div key={`bet${i}`} data-anchor={`bet${i}`}>
              <div className="bet3d">{fmt(seat.bet)}</div>
            </div>
          ) : null,
        )}
        <div data-anchor="pot">
          <div className="pot3d" data-pot />
        </div>
      </div>
    </TableCanvas>
  );
}

function TableCanvas({ scene, children }: { scene: ReactNode; children: ReactNode }) {
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <Canvas shadows="percentage" dpr={[1, 2]} camera={{ fov: 40, position: [0, 7, 7] }}>
        <color attach="background" args={['#07090d']} />
        <fog attach="fog" args={['#07090d', 14, 32]} />
        <ambientLight intensity={0.25} />
        <spotLight
          position={[0, 9, 1.5]}
          angle={0.62}
          penumbra={0.7}
          intensity={260}
          decay={2}
          color="#fff1dc"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0004}
        />
        <directionalLight position={[-4, 5, 6]} intensity={0.35} />
        <Environment resolution={128}>
          <Lightformer
            form="rect"
            intensity={1.6}
            position={[0, 6, 0]}
            rotation-x={Math.PI / 2}
            scale={[8, 4, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.6}
            position={[-6, 2, 3]}
            rotation-y={Math.PI / 2}
            scale={[6, 2, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.6}
            position={[6, 2, 3]}
            rotation-y={-Math.PI / 2}
            scale={[6, 2, 1]}
          />
        </Environment>
        {scene}
      </Canvas>
      {children}
    </div>
  );
}

function World({ hand, overlay }: { hand: DemoHand; overlay: RefObject<HTMLDivElement | null> }) {
  const t0 = useRef<number | null>(null);
  return (
    <ClockCtx.Provider value={t0}>
      <ResponsiveWorld>{(d) => <HandScene d={d} hand={hand} overlay={overlay} />}</ResponsiveWorld>
    </ClockCtx.Provider>
  );
}

function ResponsiveWorld({ children }: { children: (d: Dims) => ReactNode }) {
  const size = useThree((s) => s.size);
  const portrait = size.height > size.width * 1.05;
  const d = useMemo(() => dimsFor(portrait), [portrait]);
  return (
    <>
      <CameraRig d={d} />
      <Table d={d} />
      {children(d)}
    </>
  );
}

/** Keeps the whole table + seats in frame for any aspect ratio. */
function CameraRig({ d }: { d: Dims }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useEffect(() => {
    const aspect = size.width / size.height;
    const dir = d.portrait ? new THREE.Vector3(0, 0.9, 0.44) : new THREE.Vector3(0, 0.72, 0.7);
    dir.normalize();
    const halfW = d.srx + (d.portrait ? 0.9 : 1.1);
    const halfH = (d.srz + 0.9) * (d.portrait ? 0.92 : 0.78);
    camera.fov = d.portrait ? 44 : 38;
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * aspect);
    const dist = Math.max(halfW / Math.tan(hHalf), halfH / Math.tan(vHalf));
    const target = new THREE.Vector3(0, 0, d.portrait ? 0.2 : 0.35);
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }, [camera, size, d]);
  return null;
}

function Table({ d }: { d: Dims }) {
  const feltGeo = useMemo(() => new THREE.ShapeGeometry(ellipseShape(d.rx, d.rz), 128), [d]);
  const feltMat = useMemo(() => {
    const t = new THREE.CanvasTexture(feltTexture(1024, Math.round((1024 * d.rz) / d.rx)));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.repeat.set(1 / (2 * d.rx), 1 / (2 * d.rz));
    t.offset.set(0.5, 0.5);
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
  }, [d]);
  const railGeo = useMemo(
    () =>
      new THREE.ExtrudeGeometry(ringShape(d.rx + 0.55, d.rz + 0.55, d.rx, d.rz), {
        depth: 0.16,
        bevelEnabled: true,
        bevelThickness: 0.1,
        bevelSize: 0.12,
        bevelSegments: 8,
        curveSegments: 128,
      }),
    [d],
  );
  const trimGeo = useMemo(
    () =>
      new THREE.ExtrudeGeometry(ringShape(d.rx + 0.04, d.rz + 0.04, d.rx - 0.02, d.rz - 0.02), {
        depth: 0.02,
        bevelEnabled: false,
        curveSegments: 128,
      }),
    [d],
  );
  return (
    <group>
      <mesh
        geometry={feltGeo}
        material={feltMat}
        rotation-x={-Math.PI / 2}
        position-y={FELT_Y}
        receiveShadow
      />
      <mesh geometry={trimGeo} rotation-x={-Math.PI / 2} position-y={FELT_Y} receiveShadow>
        <meshStandardMaterial color="#c9a05a" metalness={0.85} roughness={0.3} />
      </mesh>
      <mesh geometry={railGeo} rotation-x={-Math.PI / 2} position-y={0.02} castShadow receiveShadow>
        <meshPhysicalMaterial
          color="#2c1a12"
          roughness={0.42}
          clearcoat={0.6}
          clearcoatRoughness={0.35}
        />
      </mesh>
      <mesh position-y={-0.4} scale={[d.rx + 0.6, 1, d.rz + 0.6]} receiveShadow>
        <cylinderGeometry args={[1, 0.9, 0.7, 96]} />
        <meshStandardMaterial color="#120b08" roughness={0.6} />
      </mesh>
      <mesh position-y={-1.7}>
        <cylinderGeometry args={[0.7, 1.1, 2, 48]} />
        <meshStandardMaterial color="#0c0d10" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-2.7} receiveShadow>
        <circleGeometry args={[30, 64]} />
        <meshStandardMaterial color="#0d1016" roughness={0.9} />
      </mesh>
    </group>
  );
}

const backMat = () => canvasMat(cardBack());

function CardMesh({
  card,
  w,
  highlighted,
  fourColorDeck,
}: {
  card?: Card;
  w: number;
  highlighted?: boolean;
  fourColorDeck?: boolean;
}) {
  const h = w * 1.4;
  return (
    <>
      {highlighted && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.001}>
          <planeGeometry args={[w + 0.044, h + 0.044]} />
          <meshBasicMaterial color="#ffcf65" toneMapped={false} />
        </mesh>
      )}
      {card && (
        <mesh
          rotation-x={-Math.PI / 2}
          position-y={0.003}
          material={canvasMat(cardFace(card, fourColorDeck))}
          castShadow
        >
          <planeGeometry args={[w, h]} />
        </mesh>
      )}
      <mesh rotation-x={Math.PI / 2} position-y={-0.003} material={backMat()} castShadow>
        <planeGeometry args={[w, h]} />
      </mesh>
    </>
  );
}

interface AnimatedCardProps {
  card?: Card;
  fourColorDeck?: boolean;
  w: number;
  to: V3;
  rotY: number;
  time: (frameSeconds: number) => number;
  flight?: { from: V3; delay: number; duration: number };
  flipAt?: number;
  flipDuration?: number;
}

function AnimatedCard({
  card,
  fourColorDeck,
  w,
  to,
  rotY,
  time,
  flight,
  flipAt,
  flipDuration = T.flipDuration,
}: AnimatedCardProps) {
  const ref = useRef<THREE.Group>(null);
  const spin = useMemo(() => Math.random() * 2 - 1, []);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const t = time(clock.elapsedTime);
    g.visible = !flight || t >= flight.delay;
    const p = flight ? easeOutCubic(clamp01((t - flight.delay) / flight.duration)) : 1;
    const f = flipAt === undefined ? 0 : easeInOutCubic(clamp01((t - flipAt) / flipDuration));
    const from = flight?.from ?? to;
    g.position.set(
      from[0] + (to[0] - from[0]) * p,
      from[1] + (to[1] - from[1]) * p + Math.sin(Math.PI * p) * 0.45 + Math.sin(Math.PI * f) * 0.3,
      from[2] + (to[2] - from[2]) * p,
    );
    g.rotation.y = spin * (1 - p) + rotY * p;
    g.rotation.z = Math.PI * (1 - f);
  });
  return (
    <group ref={ref} visible={false}>
      <CardMesh card={card} w={w} fourColorDeck={fourColorDeck} />
    </group>
  );
}

function DealtCard({
  from,
  delay,
  duration = T.dealDuration,
  ...props
}: Omit<AnimatedCardProps, 'time' | 'flight'> & { from: V3; delay: number; duration?: number }) {
  const time = useHandTime();
  return <AnimatedCard {...props} time={time} flight={{ from, delay, duration }} />;
}

const chipGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.034, 32);
const sideMats = new Map<string, THREE.MeshStandardMaterial>();
function chipMats(spec: ChipSpec) {
  let side = sideMats.get(spec.color);
  if (!side) {
    side = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.35 });
    sideMats.set(spec.color, side);
  }
  const top = canvasMat(chipTop(spec), { alphaTest: 0, roughness: 0.35 });
  return [side, top, top];
}

function ChipStack({ amount, scale = 1 }: { amount: number; scale?: number }) {
  return (
    <group scale={scale}>
      {chipsFor(amount, 7).map((spec, i) => (
        <mesh
          key={i}
          geometry={chipGeo}
          material={chipMats(spec)}
          position={[(i % 2) * 0.006, 0.017 + i * 0.036, 0]}
          rotation-y={i * 0.7}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  );
}

/** A seated player's chips: short columns per denomination, laid out side by side. */
function PlayerStack({ amount, rotY }: { amount: number; rotY: number }) {
  const columns = stackColumns(amount);
  const gap = 0.3;
  return (
    <group rotation-y={rotY}>
      {columns.map((column, c) => (
        <group key={c} position={[(c - (columns.length - 1) / 2) * gap, 0, (c % 2) * 0.06]}>
          {column.map((spec, i) => (
            <mesh
              key={i}
              geometry={chipGeo}
              material={chipMats(spec)}
              position={[((i * 7) % 3) * 0.004, 0.017 + i * 0.036, 0]}
              rotation-y={i * 0.7 + c}
            />
          ))}
        </group>
      ))}
    </group>
  );
}

interface Key {
  at: number;
  p: V3;
}
/** Moves children through keyframes; visible only between showAt and hideAt. */
function Mover({
  keys,
  showAt,
  hideAt = Infinity,
  time,
  children,
}: {
  keys: Key[];
  showAt: number;
  hideAt?: number;
  time?: (frameSeconds: number) => number;
  children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  const handTime = useHandTime();
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const t = (time ?? handTime)(clock.elapsedTime);
    g.visible = t >= showAt && t < hideAt;
    let pos = keys[0]!.p;
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i]!;
      const b = keys[i + 1]!;
      if (t >= a.at)
        pos = t >= b.at ? b.p : lerp3(a.p, b.p, easeInOutCubic((t - a.at) / (b.at - a.at)));
    }
    g.position.set(...pos);
  });
  return (
    <group ref={ref} visible={false}>
      {children}
    </group>
  );
}

interface Anchor {
  pos: V3;
  showAt?: number;
  hideAt?: number;
}
const projected = new THREE.Vector3();

function projectAnchors(
  root: HTMLDivElement,
  anchors: ReadonlyMap<string, Anchor>,
  camera: THREE.Camera,
  size: { width: number; height: number },
  time = 0,
) {
  root.querySelectorAll<HTMLElement>('[data-anchor]').forEach((el) => {
    const a = anchors.get(el.dataset.anchor!);
    if (!a) return;
    projected.set(...a.pos).project(camera);
    const x = ((projected.x + 1) / 2) * size.width;
    const y = ((1 - projected.y) / 2) * size.height;
    el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    el.style.opacity = time >= (a.showAt ?? 0) && time < (a.hideAt ?? Infinity) ? '1' : '0';
  });
}

export type SeatBadgeKind = 'fold' | 'check' | 'call' | 'raise' | 'allin' | 'thinking';

export interface LiveTableProps {
  seats: readonly {
    index: number;
    name: string;
    stack: number;
    bet: number;
    isViewer: boolean;
    hasCards: boolean;
    cards?: readonly [Card, Card];
    folded?: boolean;
    blind?: 'SB' | 'BB' | null;
    badge?: { text: string; kind: SeatBadgeKind } | null;
    /** Hand-strength hint, shown beside the viewer's nameplate. */
    hint?: string | null;
    winner?: boolean;
  }[];
  /** End-of-hand result, shown in place of the pot. */
  banner?: { title: string; detail?: string | null } | null;
  /** Interactive markers for empty seats, keyed by relative seat index. */
  openSeats?: readonly { index: number; node: ReactNode }[];
  turnTimer?: { deadline: number; totalMs: number } | null;
  board: readonly Card[];
  fourColorDeck: boolean;
  reactions: readonly { index: number; emoji: string }[];
  highlightedCards: readonly Card[];
  pot: number;
  dealer: number | null;
  active: number | null;
  animation: (PokerCardAnimation & { startedAt: number }) | null;
  chipMotion: (Omit<PokerChipMotion, 'elapsedMs' | 'id'> & { startedAt: number }) | null;
  payout: { startedAt: number; awards: readonly [index: number, amount: number][] } | null;
}

const WAGER_SECONDS = 0.15;
const SWEEP_END = 0.38;
const motionQuery = '(prefers-reduced-motion: reduce)';
const prefersReducedMotion = () => window.matchMedia(motionQuery).matches;
function subscribeToMotionPreference(change: () => void) {
  const query = window.matchMedia(motionQuery);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

export function LiveTable3D(model: LiveTableProps) {
  const overlay = useRef<HTMLDivElement>(null);
  return (
    <TableCanvas
      scene={
        <ResponsiveWorld>
          {(d) => <LiveScene d={d} model={model} overlay={overlay} />}
        </ResponsiveWorld>
      }
    >
      <div className="overlay3d" ref={overlay}>
        {model.seats.map((seat) => {
          const active = seat.index === model.active;
          const timer = active ? model.turnTimer : null;
          const elapsed = timer ? Math.max(0, timer.totalMs - (timer.deadline - Date.now())) : 0;
          return (
            <div key={seat.index} data-anchor={`seat${seat.index}`} aria-hidden="true">
              <div
                className={`seat3d${active ? ' active' : ''}${timer ? ' timed' : ''}${seat.folded ? ' folded' : ''}${seat.winner ? ' winner' : ''}`}
              >
                <div
                  className="avatar live-avatar"
                  key={timer ? timer.deadline : 'idle'}
                  style={
                    timer
                      ? ({
                          '--turn-duration': `${timer.totalMs}ms`,
                          '--turn-delay': `-${elapsed}ms`,
                        } as CSSProperties)
                      : undefined
                  }
                >
                  {seat.name.slice(0, 1).toUpperCase()}
                  {seat.blind && (
                    <span className={`blind3d ${seat.blind.toLowerCase()}`}>{seat.blind}</span>
                  )}
                </div>
                <div className="plate">
                  <div className="name">{seat.name}</div>
                  <div className="stack">{fmt(seat.stack)}</div>
                  {seat.hint && <div className="hint3d">{seat.hint}</div>}
                </div>
                {seat.badge && (
                  <div className={`badge3d ${seat.badge.kind}`}>{seat.badge.text}</div>
                )}
              </div>
            </div>
          );
        })}
        {model.seats
          .filter((seat) => seat.bet > 0)
          .map((seat) => (
            <div key={seat.index} data-anchor={`bet${seat.index}`} aria-hidden="true">
              <div className="bet3d">{fmt(seat.bet)}</div>
            </div>
          ))}
        {model.banner ? (
          <div data-anchor="pot" role="status">
            <div className="winner-banner">
              <strong>🏆 {model.banner.title}</strong>
              {model.banner.detail && <span>{model.banner.detail}</span>}
            </div>
          </div>
        ) : (
          model.pot > 0 && (
            <div data-anchor="pot" aria-hidden="true">
              <div className="pot3d">Pot {fmt(model.pot)}</div>
            </div>
          )
        )}
        {model.reactions.map(({ index, emoji }) => (
          <div key={`reaction${index}`} data-anchor={`reaction${index}`} aria-hidden="true">
            <span className="seat-reaction">{emoji}</span>
          </div>
        ))}
        {model.openSeats?.map(({ index, node }) => (
          <div key={`open${index}`} data-anchor={`open${index}`} className="open-seat-anchor">
            {node}
          </div>
        ))}
      </div>
    </TableCanvas>
  );
}

function LiveScene({
  d,
  model,
  overlay,
}: {
  d: Dims;
  model: LiveTableProps;
  overlay: RefObject<HTMLDivElement | null>;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const reduceMotion = useSyncExternalStore(subscribeToMotionPreference, prefersReducedMotion);
  const animation = reduceMotion ? null : model.animation;
  const payout = reduceMotion ? null : model.payout;
  const chipMotion = reduceMotion ? null : model.chipMotion;
  const chipTime = chipMotion ? () => (performance.now() - chipMotion.startedAt) / 1000 : undefined;
  const collected = chipMotion?.collected ?? [];
  const sweepEndsAt = chipMotion && collected.length ? chipMotion.startedAt + SWEEP_END * 1000 : 0;
  const payoutStartsAt = payout ? Math.max(payout.startedAt, sweepEndsAt) : 0;
  const time = animation ? () => (performance.now() - animation.startedAt) / 1000 : undefined;
  const deal = (animation?.dealMs ?? 0) / 1000;
  const board = (animation?.boardMs ?? 0) / 1000;
  const showdown = (animation?.showdownMs ?? 0) / 1000;
  const boardFrom = animation?.boardFrom ?? model.board.length;
  const center: V3 = [0, FELT_Y, 0];
  const deck: V3 = [0, FELT_Y + 0.02, -d.rz * 0.6];
  const potZ = d.portrait ? 1.05 : 0.75;
  const potChips: V3 = [-0.45, FELT_Y, potZ];
  const banked = model.pot - model.seats.reduce((total, seat) => total + seat.bet, 0);
  const sweeping = collected.reduce((total, { amount }) => total + amount, 0);
  const potBeforeSweep =
    (payout && payoutStartsAt > payout.startedAt
      ? payout.awards.reduce((total, [, amount]) => total + amount, 0)
      : banked) - sweeping;
  const boardW = d.portrait ? 0.52 : 0.56;
  const highlighted = (card: Card) =>
    model.highlightedCards.some(({ rank, suit }) => card.rank === rank && card.suit === suit);
  const anchors = new Map<string, Anchor>([['pot', { pos: [0.35, 0.2, potZ] }]]);
  for (const { index, bet } of model.seats) {
    const [x, , z] = seatPos(d, index);
    anchors.set(`seat${index}`, { pos: [x, 0.35, z] });
    if (bet) anchors.set(`bet${index}`, { pos: [x / 2, 0.45, z / 2] });
  }
  for (const { index } of model.openSeats ?? []) {
    const [x, , z] = seatPos(d, index);
    anchors.set(`open${index}`, { pos: [x, 0.35, z] });
  }
  for (const { index } of model.reactions) {
    const [x, , z] = seatPos(d, index);
    anchors.set(`reaction${index}`, { pos: [x, 0.35, z] });
  }
  useFrame(() => {
    if (overlay.current) projectAnchors(overlay.current, anchors, camera, size);
  });
  return (
    <>
      {model.dealer !== null && <DealerButton position={buttonPosition(d, model.dealer)} />}
      {time && (deal > 0 || board > 0) && (
        <group position={deck} rotation-z={Math.PI}>
          <CardMesh w={0.42} />
        </group>
      )}
      {chipTime && collected.length ? (
        <>
          <Mover time={chipTime} showAt={0} hideAt={SWEEP_END} keys={[{ at: 0, p: potChips }]}>
            <ChipStack amount={potBeforeSweep} scale={1.2} />
          </Mover>
          <Mover time={chipTime} showAt={SWEEP_END} keys={[{ at: 0, p: potChips }]}>
            <ChipStack amount={banked} scale={1.2} />
          </Mover>
          {collected.map(({ seat, amount }) => {
            const position = seatPos(d, seat);
            const bet = lerp3(position, center, 0.5);
            const wager = Math.min(
              amount,
              chipMotion?.wagers.find((p) => p.seat === seat)?.amount ?? 0,
            );
            const sweep = [
              { at: WAGER_SECONDS, p: bet },
              { at: SWEEP_END, p: potChips },
            ];
            return (
              <group key={seat}>
                {amount > wager && (
                  <Mover time={chipTime} showAt={0} hideAt={SWEEP_END} keys={sweep}>
                    <ChipStack amount={amount - wager} />
                  </Mover>
                )}
                {wager > 0 && (
                  <Mover
                    time={chipTime}
                    showAt={0}
                    hideAt={SWEEP_END}
                    keys={[{ at: 0, p: lerp3(position, center, 0.22) }, ...sweep]}
                  >
                    <ChipStack amount={wager} />
                  </Mover>
                )}
              </group>
            );
          })}
        </>
      ) : (
        <group position={potChips}>
          <ChipStack amount={banked} scale={1.2} />
        </group>
      )}
      {payout?.awards.map(([index, amount]) => (
        <Mover
          key={index}
          time={() => (performance.now() - payoutStartsAt) / 1000}
          showAt={0}
          hideAt={1}
          keys={[
            { at: 0, p: potChips },
            { at: 0.75, p: lerp3(seatPos(d, index), center, 0.22) },
          ]}
        >
          <ChipStack amount={amount} />
        </Mover>
      ))}
      {model.board.map((card, i) => {
        const position: V3 = [(i - 2) * (boardW + 0.08), FELT_Y + 0.004, -0.1];
        if (time && i >= boardFrom) {
          const order = (i - boardFrom) / Math.max(1, model.board.length - boardFrom - 1);
          const delay = deal + order * board * 0.45;
          return (
            <AnimatedCard
              key={i}
              card={card}
              fourColorDeck={model.fourColorDeck}
              w={boardW}
              to={position}
              rotY={0}
              time={time}
              flight={{ from: deck, delay, duration: board * 0.35 }}
              flipAt={delay + board * 0.28}
              flipDuration={board * 0.25}
            />
          );
        }
        return (
          <group key={i} position={position}>
            <CardMesh
              card={card}
              w={boardW}
              highlighted={highlighted(card)}
              fourColorDeck={model.fourColorDeck}
            />
          </group>
        );
      })}
      {model.seats.map((seat, i) => {
        const position = seatPos(d, seat.index);
        const [x, , z] = lerp3(position, center, seat.index === HERO ? 0.45 : 0.3);
        const angle = seatAngle(seat.index);
        const bet = lerp3(position, center, 0.5);
        const wager = chipMotion?.wagers.find((p) => p.seat === seat.index)?.amount ?? 0;
        const tangent: V3 = [-Math.sin(angle), 0, Math.cos(angle)];
        const stackAt = lerp3(position, center, seat.index === HERO ? 0.42 : 0.38);
        const stackSide = seat.index === HERO ? 1.1 : 0.8;
        return (
          <group key={seat.index}>
            {seat.stack > 0 && (
              <group
                position={[
                  stackAt[0] - tangent[0] * stackSide,
                  FELT_Y,
                  stackAt[2] - tangent[2] * stackSide,
                ]}
              >
                <PlayerStack amount={seat.stack} rotY={-angle + Math.PI / 2} />
              </group>
            )}
            {seat.bet > 0 &&
              (chipTime && wager > 0 && !collected.length ? (
                <>
                  <Mover
                    time={chipTime}
                    showAt={0}
                    hideAt={WAGER_SECONDS}
                    keys={[{ at: 0, p: bet }]}
                  >
                    <ChipStack amount={seat.bet - wager} />
                  </Mover>
                  <Mover
                    time={chipTime}
                    showAt={0}
                    hideAt={WAGER_SECONDS}
                    keys={[
                      { at: 0, p: lerp3(position, center, 0.22) },
                      { at: WAGER_SECONDS, p: bet },
                    ]}
                  >
                    <ChipStack amount={wager} />
                  </Mover>
                  <Mover time={chipTime} showAt={WAGER_SECONDS} keys={[{ at: 0, p: bet }]}>
                    <ChipStack amount={seat.bet} />
                  </Mover>
                </>
              ) : (
                <group position={bet}>
                  <ChipStack amount={seat.bet} />
                </group>
              ))}
            {seat.hasCards &&
              ([0, 1] as const).map((k) => {
                const card = seat.cards?.[k];
                const offset = (k === 0 ? -1 : 1) * (seat.index === HERO ? 0.33 : 0.18);
                const target: V3 = [
                  x - Math.sin(angle) * offset,
                  FELT_Y + 0.012,
                  z + Math.cos(angle) * offset,
                ];
                const rotY = -angle + Math.PI / 2;
                const w = seat.index === HERO ? 0.6 : 0.42;
                const order = (k * model.seats.length + i) / (2 * model.seats.length - 1);
                const delay = order * deal * 0.52;
                const flipAt = !card
                  ? undefined
                  : seat.isViewer
                    ? deal > 0
                      ? delay + deal * 0.29
                      : undefined
                    : showdown > 0
                      ? deal + board + k * showdown * 0.2
                      : undefined;
                if (time && (deal > 0 || flipAt !== undefined)) {
                  return (
                    <AnimatedCard
                      key={k}
                      card={card}
                      fourColorDeck={model.fourColorDeck}
                      w={w}
                      to={target}
                      rotY={rotY}
                      time={time}
                      flight={deal > 0 ? { from: deck, delay, duration: deal * 0.31 } : undefined}
                      flipAt={flipAt}
                      flipDuration={seat.isViewer ? deal * 0.18 : showdown * 0.75}
                    />
                  );
                }
                return (
                  <group
                    key={k}
                    position={target}
                    rotation-y={rotY}
                    rotation-z={card ? 0 : Math.PI}
                  >
                    <CardMesh
                      card={card}
                      w={w}
                      highlighted={card && highlighted(card)}
                      fourColorDeck={model.fourColorDeck}
                    />
                  </group>
                );
              })}
          </group>
        );
      })}
    </>
  );
}

function buttonPosition(d: Dims, seat: number): V3 {
  const pos = seatPos(d, seat);
  const base = lerp3(pos, [0, FELT_Y, 0], 0.3);
  const length = Math.hypot(pos[0], pos[2]);
  return [base[0] - (pos[2] / length) * 0.5, FELT_Y + 0.015, base[2] + (pos[0] / length) * 0.5];
}

function HandScene({
  d,
  hand,
  overlay,
}: {
  d: Dims;
  hand: DemoHand;
  overlay: RefObject<HTMLDivElement | null>;
}) {
  const center: V3 = [0, FELT_Y, 0];
  const deck: V3 = d.portrait ? [0, FELT_Y + 0.02, -d.rz * 0.6] : [0, FELT_Y + 0.02, -d.rz * 0.62];
  const potPos: V3 = d.portrait ? [0, FELT_Y, 1.05] : [0, FELT_Y, 0.75];
  const potChips: V3 = [potPos[0] - 0.45, potPos[1], potPos[2]];
  const time = useHandTime();
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const startPot = Math.max(0, hand.pot - hand.seats.reduce((a, s) => a + s.bet, 0));

  // World anchors for the DOM overlay (seat plates, bet labels, pot label).
  const anchors = new Map<string, Anchor>();
  hand.seats.forEach((seat, i) => {
    const p = seatPos(d, i);
    anchors.set(`seat${i}`, { pos: [p[0], 0.35, p[2]] });
    if (seat.bet) {
      const bp = lerp3(p, center, 0.5);
      anchors.set(`bet${i}`, {
        pos: [bp[0], 0.45, bp[2]],
        showAt: T.betsStart + i * 0.05 + T.betsDuration,
        hideAt: T.collectStart,
      });
    }
  });
  anchors.set('pot', { pos: [potPos[0] + 0.35, 0.2, potPos[2]] });

  useFrame(({ clock }) => {
    const root = overlay.current;
    if (!root) return;
    const t = time(clock.elapsedTime);
    projectAnchors(root, anchors, camera, size, t);
    const pot = root.querySelector<HTMLElement>('[data-pot]');
    const p = easeOutCubic(clamp01((t - (T.collectStart + T.collectDuration - 0.1)) / 0.6));
    if (pot) pot.textContent = `Pot ${fmt(Math.round(startPot + (hand.pot - startPot) * p))}`;
  });

  const boardW = d.portrait ? 0.52 : 0.56;
  const boardGap = boardW + 0.08;

  return (
    <group>
      {[0, 1, 2].map((i) => (
        <group key={i} position={[deck[0], deck[1] + i * 0.008, deck[2]]} rotation-y={Math.PI / 2}>
          <CardMesh w={0.42} />
        </group>
      ))}

      <DealerButton position={buttonPosition(d, hand.dealer)} />

      {dealOrder(hand.dealer, SEAT_COUNT).map(([seatIdx, k, order]) => {
        const sp = seatPos(d, seatIdx);
        const isHero = seatIdx === HERO;
        const base = lerp3(sp, center, isHero ? 0.45 : 0.27);
        const a = seatAngle(seatIdx);
        const tangent: V3 = [-Math.sin(a), 0, Math.cos(a)];
        const off = (k === 0 ? -1 : 1) * (isHero ? 0.36 : 0.15);
        const to: V3 = [
          base[0] + tangent[0] * off,
          FELT_Y + 0.004 + k * 0.006,
          base[2] + tangent[2] * off * (d.portrait ? 1 : 0.6),
        ];
        return (
          <DealtCard
            key={`h${order}`}
            card={isHero ? hand.seats[seatIdx]!.cards[k] : undefined}
            w={isHero ? 0.62 : 0.42}
            from={deck}
            to={to}
            rotY={(k === 0 ? 0.08 : -0.08) + (isHero ? 0 : -a + Math.PI / 2)}
            delay={T.dealStart + order * T.dealStagger}
            flipAt={isHero ? T.heroFlip + k * 0.12 : undefined}
          />
        );
      })}

      {hand.board.map((card, i) => {
        const { land, flip } = boardTiming(i);
        return (
          <DealtCard
            key={`b${i}`}
            card={card}
            w={boardW}
            from={deck}
            to={[(i - 2) * boardGap, FELT_Y + 0.004, d.portrait ? -0.1 : -0.12]}
            rotY={0}
            delay={land}
            duration={0.38}
            flipAt={flip}
          />
        );
      })}

      {hand.seats.map((seat, i) => {
        if (!seat.bet) return null;
        const sp = seatPos(d, i);
        const bp = lerp3(sp, center, 0.5);
        const start = T.betsStart + i * 0.05;
        return (
          <group key={`bet${i}`}>
            <Mover
              showAt={start}
              hideAt={T.collectStart + T.collectDuration}
              keys={[
                { at: start, p: sp },
                { at: start + T.betsDuration, p: bp },
                { at: T.collectStart, p: bp },
                { at: T.collectStart + T.collectDuration, p: potChips },
              ]}
            >
              <ChipStack amount={seat.bet} />
            </Mover>
          </group>
        );
      })}

      <Mover showAt={T.collectStart + T.collectDuration - 0.1} keys={[{ at: 0, p: potChips }]}>
        <ChipStack amount={hand.pot} scale={1.2} />
      </Mover>
    </group>
  );
}

let dealerMat: THREE.MeshStandardMaterial | undefined;
function DealerButton({ position }: { position: V3 }) {
  const mats = useMemo(() => {
    if (!dealerMat) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#f3f4f6';
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#111';
      ctx.font = '900 72px Inter, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('D', 64, 70);
      dealerMat = canvasMat(c, { alphaTest: 0, roughness: 0.3 });
    }
    const side = new THREE.MeshStandardMaterial({ color: '#d6d9e0', roughness: 0.3 });
    return [side, dealerMat, dealerMat];
  }, []);
  return (
    <mesh position={position} material={mats} castShadow>
      <cylinderGeometry args={[0.17, 0.17, 0.05, 40]} />
    </mesh>
  );
}

import { memo, useEffect, useRef } from 'react';

const K = 46;
const VIEW = '-480 -440 960 760';
const at = (x, y, z = 0) => [(x - y) * 0.7071 * K, ((x + y) * 0.6124 - z * 0.5) * K];
const text = (list) => list.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
const points = (...corners) => text(corners.map((c) => at(...c)));
const ring = (r) => ({ rx: r * K, ry: r * K * 0.866 });

const LOOP = 14.8;
const SLOW_AT = 2;
const STOP_AT = 3.2;
const GO_AT = 7.2;
const START = -12.8;
const WALK_X = -0.5;
const WALK_FROM = -8.6;
const WALK_SPEED = 1.5;
const PERSON_SCALE = 1.35;
const COLORS = { Running: '#7fd1c7', Slowing: '#f2ac3c', Stopped: '#f0605c' };

const DRIVE = [[SLOW_AT, 3, 3], [STOP_AT - SLOW_AT, 3, 1.3], [0.9, 1.3, 0], [GO_AT - STOP_AT - 0.9, 0, 0], [1.6, 0, 3], [9, 3, 3]];

const GAP = 1.5;
const BAY = 1.7;
const BAYS = 10;
const BLOCKS = [-19.7, -12.1, -4.5, 3, 10.6];
const DEPTH = 2.9;
const FACTORY = -4.5;
const FACTORY_WALLS = [[1.65, 3.03, -3.1, -1.74], [6.7, 14.6, -3.1, -1.8]];
const WALLS = BLOCKS.flatMap((y) => [[-GAP - BAYS * BAY, -GAP, y, y + DEPTH], ...(y === FACTORY ? FACTORY_WALLS : [[GAP, GAP + BAYS * BAY, y, y + DEPTH]])]);

const CYCLE = LOOP / 4;
const PICK_AT = 0.6;
const DROP_AT = 2.3;
const BELT_SPEED = 0.7;
const BELT = { from: 2.8, to: 9.4, y: -4.4, width: 0.8, top: 0.75 };
const ARM = { x: 3.95, y: -2.6, shoulder: 0.75, link: 1.08 };
const PICK = [3.55, -4, BELT.top + 0.5];
const DROPS = [[2.02, -2.75], [2.66, -2.75], [2.02, -2.12], [2.66, -2.12]].map(([x, y]) => [x, y, 1.2]);
const CARTON = 0.56;
const PRESS_BAYS = 2;
const PRESS = { x: -3.9, X: -1.6, y: -3.9, Y: -1.75, side: 0.34, bed: 0.6, crown: 2.5, top: 3.2 };
const STROKE = CYCLE / 2;
const HIT = 0.5;

const fade = (v, from, to) => Math.max(0, Math.min(1, (v - from) / (to - from)));
const ease = (u) => u * u * (3 - 2 * u);
const levelAt = (t) => (t >= STOP_AT && t < GO_AT ? 'Stopped' : t >= SLOW_AT && t < STOP_AT ? 'Slowing' : 'Running');
const levelAge = (t) => t - (t >= GO_AT ? GO_AT : t >= STOP_AT ? STOP_AT : t >= SLOW_AT ? SLOW_AT : -9);

function travel(phases, start, t) {
  let pos = start;
  let speed = 0;
  let accel = 0;
  for (const [length, from, to] of phases) {
    const u = Math.min(t / length, 1);
    pos += length * (from * u + (to - from) * (u ** 3 - u ** 4 / 2));
    speed = from + (to - from) * u * u * (3 - 2 * u);
    accel = ((to - from) * 6 * u * (1 - u)) / length;
    t -= length;
    if (t <= 0) break;
  }
  return { pos, speed, accel };
}

const polar = ([x, y, z]) => [Math.atan2(y - ARM.y, x - ARM.x), Math.hypot(x - ARM.x, y - ARM.y), z];

function armAt(t) {
  const now = (t - PICK_AT + LOOP) % LOOP;
  const index = Math.floor(now / CYCLE);
  const u = now - index * CYCLE;
  const pick = polar(PICK);
  const drop = polar(DROPS[index]);
  for (const p of [pick, drop]) if (p[0] > 0) p[0] -= 2 * Math.PI;
  const high = (p) => [p[0], p[1], 1.95];
  const drops = DROP_AT - PICK_AT;
  const keys = [[0, pick], [0.35, high(pick)], [1.3, high(drop)], [drops, drop], [drops + 0.35, high(drop)], [drops + 1.3, high(pick)], [CYCLE, pick]];
  const k = keys.findIndex(([time]) => time > u);
  const [[t0, a], [t1, b]] = [keys[k - 1], keys[k]];
  const [angle, reach, z] = a.map((v, i) => v + (b[i] - v) * ease((u - t0) / (t1 - t0)));
  const rise = z + 0.22 - ARM.shoulder;
  const span = Math.min(Math.hypot(reach, rise), ARM.link * 2 - 0.01);
  const tilt = Math.atan2(rise, reach) + Math.acos(span / (2 * ARM.link));
  const along = (r, height) => [ARM.x + Math.cos(angle) * r, ARM.y + Math.sin(angle) * r, height];
  return {
    tip: along(reach, z),
    joints: [along(0, ARM.shoulder), along(Math.cos(tilt) * ARM.link, ARM.shoulder + Math.sin(tilt) * ARM.link), along(reach, z + 0.22), along(reach, z)],
  };
}

function ramAt(t) {
  const u = (t / STROKE) % 1;
  const height = u < 0.38 ? 1 : u < HIT ? 1 - ((u - 0.38) / (HIT - 0.38)) ** 2 : u < 0.62 ? 0 : ease(Math.min(1, (u - 0.62) / 0.34));
  return { height, since: ((u - HIT + 1) % 1) * STROKE };
}

function cartonAt(index, t, tip) {
  const picked = index * CYCLE + PICK_AT;
  const dropped = index * CYCLE + DROP_AT;
  if (t < picked) return [PICK[0] + (picked - t) * BELT_SPEED, PICK[1], PICK[2]];
  return t < dropped ? tip : DROPS[index];
}

const SIGHT = 6.5;
const RAYS = Array.from({ length: 53 }, (_, i) => ((i - 26) * 2.4 * Math.PI) / 180).map((a) => [Math.cos(a), Math.sin(a)]);

function sightFrom(x) {
  const corners = RAYS.map(([dx, dy]) => {
    let reach = SIGHT;
    for (const [x0, x1, y0, y1] of WALLS) {
      const tx = [(x0 - x) / dx, (x1 - x) / dx].sort((a, b) => a - b);
      const ty = dy === 0 ? (y0 <= 0 && y1 >= 0 ? [-Infinity, Infinity] : [1, 0]) : [y0 / dy, y1 / dy].sort((a, b) => a - b);
      const near = Math.max(tx[0], ty[0]);
      if (near >= 0 && near <= Math.min(tx[1], ty[1])) reach = Math.min(reach, near);
    }
    return at(dx * reach, dy * reach);
  });
  return text([[0, 0], ...corners]);
}

function Box({ x, y, z = 0, w, d, h, top, left, right }) {
  const [X, Y, Z] = [x + w, y + d, z + h];
  return (
    <>
      <polygon points={points([x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z])} fill={left} />
      <polygon points={points([X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z])} fill={right} />
      <polygon points={points([x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z])} fill={top} />
    </>
  );
}

const CARTONS = [
  { top: '#3f7c60', left: '#2f674d', right: '#21513b' },
  { top: '#346e53', left: '#265941', right: '#1c4632' },
  { top: '#5c9179', left: '#447a61', right: '#31614a' },
];
const SHELF = { top: '#2a5e46', left: '#448365', right: '#204c38' };
const POST = { top: '#6ba98c', left: '#5a987b', right: '#2f644b' };

function Bay({ x, y, seed, front, last }) {
  return (front ? [0, 1, 2] : [2]).map((level) => {
    const z = 0.12 + level * 1.05;
    const n = (seed + level * 11) % 13;
    const wide = n % 3 !== 1;
    const h = 0.5 + (n % 4) * 0.1;
    return (
      <g key={level}>
        <Box x={x} y={y} z={z - 0.1} w={BAY} d={1.4} h={0.1} {...SHELF} />
        {n !== 4 && <Box x={x + 0.14} y={y + 0.12} z={z} w={wide ? 1.4 : 0.66} d={1.16} h={h} {...CARTONS[n % 3]} />}
        {n !== 4 && !wide && <Box x={x + 0.9} y={y + 0.12} z={z} w={0.64} d={1.16} h={h - 0.14} {...CARTONS[(n + 1) % 3]} />}
        {front && (last ? [x, x + BAY] : [x]).map((post) => <Box key={post} x={post - 0.04} y={y + 1.36} z={z - 0.1} w={0.08} d={0.08} h={1.05} {...POST} />)}
      </g>
    );
  });
}

const Racks = memo(function Racks() {
  return BLOCKS.flatMap((y, block) => {
    const length = y === FACTORY ? BAYS - PRESS_BAYS : BAYS;
    return (y === FACTORY ? [-GAP - BAYS * BAY] : [-GAP - BAYS * BAY, GAP]).flatMap((start, half) =>
      Array.from({ length }, (_, bay) => {
        const x = start + bay * BAY;
        const [sx, sy] = at(x + BAY / 2, y + DEPTH / 2, 1.5);
        if (Math.abs(sx) > 720 || Math.abs(sy + 60) > 560) return null;
        const seed = block * 7 + half * 3 + bay * 5;
        return (
          <g key={`${block}-${half}-${bay}`} className="scene-bay" style={{ animationDelay: `${Math.round(Math.hypot(sx, sy + 60) * 0.9)}ms` }}>
            <Bay x={x} y={y} seed={seed + 4} last={bay === length - 1} />
            <Bay x={x} y={y + 1.5} seed={seed} front last={bay === length - 1} />
          </g>
        );
      })
    );
  });
});

const Floor = memo(function Floor() {
  const line = ([x1, y1, x2, y2]) => {
    const [a, b] = [at(x1, y1), at(x2, y2)];
    return <line key={`${x1} ${y1} ${x2} ${y2}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />;
  };
  const joints = [];
  for (let n = -22; n <= 22; n += 4) joints.push([n, -22, n, 22], [-22, n, 22, n]);
  return (
    <>
      <g stroke="#1c4532" strokeWidth="1">{joints.map(line)}</g>
      <g stroke="#417b60" strokeWidth="2.5">
        {[-1.35, 2.75].flatMap((y) => [[-22, y, -1.7, y], [1.7, y, 22, y]]).map(line)}
      </g>
      {[-0.95, -0.2, 0.55, 1.3, 2.05].map((y) => (
        <polygon key={y} points={points([-1.3, y], [1.3, y], [1.3, y + 0.38], [-1.3, y + 0.38])} fill="#2e634a" />
      ))}
    </>
  );
});

const Vehicle = memo(function Vehicle() {
  return (
    <>
      <polygon points={points([-1.1, -0.6], [1.15, -0.6], [1.15, 0.9], [-1.1, 0.9])} fill="#081e14" opacity="0.4" />
      {[-0.7, 0.45].map((x) => <Box key={x} x={x} y={0.5} w={0.3} d={0.18} h={0.2} top="#0c2218" left="#0c2218" right="#0c2218" />)}
      <Box x={-1.05} y={-0.65} z={0.12} w={2.1} d={1.3} h={0.42} top="#ffffff" left="#c8d4cf" right="#a9bab2" />
      <g data-part="strip" fill="currentColor">
        <polygon points={points([1.05, -0.5, 0.24], [1.05, 0.5, 0.24], [1.05, 0.5, 0.42], [1.05, -0.5, 0.42])} />
        <polygon points={points([-0.9, 0.65, 0.24], [0.9, 0.65, 0.24], [0.9, 0.65, 0.4], [-0.9, 0.65, 0.4])} />
        <polygon points={points([0.78, -0.5, 0.54], [0.9, -0.5, 0.54], [0.9, 0.5, 0.54], [0.78, 0.5, 0.54])} />
      </g>
      <g data-part="cargo">
        <Box x={-0.9} y={-0.52} z={0.54} w={1.5} d={1.04} h={0.12} top="#b98a5c" left="#a5794e" right="#8a6440" />
        <Box x={-0.84} y={-0.46} z={0.66} w={0.7} d={0.92} h={0.85} top="#e9cfac" left="#d3b188" right="#b8966e" />
        <Box x={-0.12} y={-0.46} z={0.66} w={0.66} d={0.92} h={0.6} top="#e9cfac" left="#d3b188" right="#b8966e" />
        <polygon points={points([-0.84, -0.06, 1.51], [-0.14, -0.06, 1.51], [-0.14, 0.06, 1.51], [-0.84, 0.06, 1.51])} fill="#cfa877" />
        <polygon points={points([-0.12, -0.06, 1.26], [0.54, -0.06, 1.26], [0.54, 0.06, 1.26], [-0.12, 0.06, 1.26])} fill="#cfa877" />
      </g>
    </>
  );
});

const KRAFT = { top: '#e9cfac', left: '#d3b188', right: '#b8966e' };
const STEEL = { top: '#a1bbaf', left: '#7a9a8b', right: '#5e7c6e' };
const PANEL = { top: '#387156', left: '#2a5d46', right: '#1f4b37' };

function Carton({ part }) {
  const half = CARTON / 2;
  return (
    <g data-part={part}>
      <Box x={-half} y={-half} z={-0.5} w={CARTON} d={CARTON} h={0.46} {...KRAFT} />
      <polygon points={points([-half, -0.04, -0.04], [half, -0.04, -0.04], [half, 0.04, -0.04], [-half, 0.04, -0.04])} fill="#cfa877" />
    </g>
  );
}

function Machine({ x, y, w, d, h }) {
  const front = y + d;
  return (
    <>
      <Box x={x} y={y} w={w} d={d} h={0.16} top="#163b2a" left="#163b2a" right="#113122" />
      <Box x={x} y={y} z={0.16} w={w} d={d} h={h} {...PANEL} />
      <polygon points={points([x + 0.2, front, 0.6], [x + w * 0.62, front, 0.6], [x + w * 0.62, front, h - 0.1], [x + 0.2, front, h - 0.1])} fill="#163b2a" />
      <polygon className="scene-glow" points={points([x + 0.3, front, 0.7], [x + w * 0.62 - 0.1, front, 0.7], [x + w * 0.62 - 0.1, front, h - 0.2], [x + 0.3, front, h - 0.2])} fill="#518d71" />
      <polygon points={points([x + w * 0.72, front, 0.95], [x + w - 0.16, front, 0.95], [x + w - 0.16, front, h - 0.1], [x + w * 0.72, front, h - 0.1])} fill="#1f4b37" />
      <Box x={x + 0.25} y={y + 0.25} z={h + 0.16} w={w * 0.45} d={d - 0.5} h={0.16} top="#437e62" left="#2f674d" right="#21513b" />
      <Box x={x + w - 0.4} y={y + 0.25} z={h + 0.16} w={0.14} d={0.14} h={0.5} {...POST} />
    </>
  );
}

const IRON = { top: '#88a899', left: '#698c7c', right: '#4c6e5e' };
const DARK = { top: '#1f4534', left: '#17392a', right: '#123022' };
const WHEEL = { y: -2.82, z: 2.05, r: 0.66 };
const wheelPoint = (angle, r) => at(PRESS.X, WHEEL.y + Math.cos(angle) * r, WHEEL.z + Math.sin(angle) * r);
const wheelRim = (r) => text(Array.from({ length: 36 }, (_, i) => wheelPoint((i * Math.PI) / 18, r)));

const PressBack = memo(function PressBack() {
  const { x, X, y, Y, side, bed, crown } = PRESS;
  return (
    <>
      <polygon points={points([x - 0.1, y, 0], [X + 0.25, y, 0], [X + 0.25, Y + 0.3, 0], [x - 0.1, Y + 0.3, 0])} fill="#081e14" opacity="0.4" />
      <Box x={x} y={y} w={X - x} d={Y - y} h={bed} {...IRON} />
      <Box x={x + side} y={y} z={bed} w={X - x - side * 2} d={0.4} h={crown - bed} {...DARK} />
      <Box x={x} y={y} z={bed} w={side} d={Y - y} h={crown - bed} {...IRON} />
      <polygon data-part="spark" points={points([x + side, y + 0.5, bed], [X - side, y + 0.5, bed], [X - side, Y, bed], [x + side, Y, bed])} fill="#ffd45c" />
    </>
  );
});

const PressRam = memo(function PressRam() {
  const { x, X, y, Y, side } = PRESS;
  const [left, right, front] = [x + side + 0.08, X - side - 0.08, Y - 0.2];
  return (
    <>
      <Box x={left} y={y + 0.5} w={right - left} d={front - y - 0.5} h={0.9} top="#e5eeea" left="#cfdcd6" right="#abc1b7" />
      <polygon points={points([left, front, 0], [right, front, 0], [right, front, 0.24], [left, front, 0.24])} fill="#ffd45c" />
      {[0, 1, 2].map((i) => (
        <polygon key={i} points={points([left + 0.14 + i * 0.5, front, 0], [left + 0.36 + i * 0.5, front, 0], [left + 0.48 + i * 0.5, front, 0.24], [left + 0.26 + i * 0.5, front, 0.24])} fill="#1b2822" />
      ))}
    </>
  );
});

const PressFront = memo(function PressFront() {
  const { x, X, y, Y, side, bed, crown, top } = PRESS;
  return (
    <>
      <Box x={X - side} y={y} z={bed} w={side} d={Y - y} h={crown - bed} {...IRON} />
      <Box x={x} y={y} z={crown} w={X - x} d={Y - y} h={top - crown} {...IRON} />
      <polygon points={wheelRim(WHEEL.r)} fill="#17392a" />
      <polygon points={wheelRim(WHEEL.r * 0.84)} fill="none" stroke="#b3c5bd" strokeWidth="4" />
    </>
  );
});

const SOUND = [0.75, 1.25, 1.75];

function Press() {
  return (
    <g className="scene-bay" style={{ animationDelay: '240ms' }}>
      <g data-part="press">
        <PressBack />
        <g data-part="ram"><PressRam /></g>
        <PressFront />
        {[0, 1].map((i) => <line key={i} data-part={`spoke${i}`} stroke="#b3c5bd" strokeWidth="4" strokeLinecap="round" />)}
        <polygon points={wheelRim(0.16)} fill="#e5eeea" />
      </g>
    </g>
  );
}

const soundArc = (r) => text(Array.from({ length: 13 }, (_, i) => ((i - 6) * Math.PI) / 20).map((a) => at(PRESS.X + Math.cos(a) * r, WHEEL.y + Math.sin(a) * r, 1.5)));

const Conveyor = memo(function Conveyor() {
  const { from, to, y, width, top } = BELT;
  return (
    <>
      {[from + 0.2, from + 2.4, from + 4.6].map((x) => <Box key={x} x={x} y={y + width - 0.14} w={0.14} d={0.14} h={top - 0.16} {...STEEL} />)}
      <Box x={from} y={y} z={top - 0.2} w={to - from} d={width} h={0.18} top="#1a4330" left="#a1bbaf" right="#7a9a8b" />
    </>
  );
});

const Rollers = memo(function Rollers() {
  const { from, to, y, width, top } = BELT;
  return Array.from({ length: Math.floor((to - from) / 0.3) - 1 }, (_, i) => {
    const [a, b] = [at(from + 0.35 + i * 0.3, y + 0.08, top), at(from + 0.35 + i * 0.3, y + width - 0.08, top)];
    return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#41755c" strokeWidth="3" strokeLinecap="round" />;
  });
});

const Pallet = memo(function Pallet() {
  return (
    <>
      <Box x={1.65} y={-3.1} w={1.38} d={1.36} h={0.14} top="#b98a5c" left="#a5794e" right="#8a6440" />
      {DROPS.map(([x, y]) => <Box key={`${x}${y}`} x={x - CARTON / 2} y={y - CARTON / 2} z={0.14} w={CARTON} d={CARTON} h={0.5} {...KRAFT} />)}
    </>
  );
});

const Machines = memo(function Machines() {
  return (
    <>
      <Machine x={6.7} y={-3.1} w={2.3} d={1.3} h={1.45} />
      <Machine x={9.5} y={-3.1} w={2.3} d={1.3} h={1.7} />
      <Machine x={12.3} y={-3.1} w={2.3} d={1.3} h={1.45} />
    </>
  );
});

const ArmBase = memo(function ArmBase() {
  return <Box x={ARM.x - 0.32} y={ARM.y - 0.32} w={0.64} d={0.64} h={0.5} {...STEEL} />;
});

function Factory() {
  return (
    <g className="scene-bay" style={{ animationDelay: '320ms' }}>
      <g data-part="operator" color={COLORS.Running} transform={`translate(${at(5.9, -4.85).map((n) => n.toFixed(1)).join(' ')}) scale(${PERSON_SCALE})`}><Person /></g>
      <Conveyor />
      <g data-part="rollers"><Rollers /></g>
      {[6, 5, 4].map((i) => <Carton key={i} part={`carton${i}`} />)}
      <Pallet />
      <g data-part="stack">{[0, 1, 2, 3].map((i) => <Carton key={i} part={`carton${i}`} />)}</g>
      <ArmBase />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <polyline data-part="armEdge" stroke="#133726" strokeWidth="17" />
        <polyline data-part="armBody" stroke="#e5eeea" strokeWidth="13" />
        <polyline data-part="armShade" stroke="#b3c5bd" strokeWidth="4" />
      </g>
      {[0, 1, 2].map((i) => <circle key={i} data-part={`joint${i}`} r={i === 2 ? 5 : 7} fill="#2e634a" stroke="#e5eeea" strokeWidth="2" />)}
      <Box x={8.2} y={-4.6} w={1.9} d={1.2} h={1.5} {...PANEL} />
      <polygon points={points([8.35, -3.4, 0.45], [9.95, -3.4, 0.45], [9.95, -3.4, 1.25], [8.35, -3.4, 1.25])} fill="#1f4b37" />
      <Machines />
    </g>
  );
}

const BackVehicle = memo(function BackVehicle() {
  return (
    <>
      <ellipse {...ring(1.55)} fill="#7cc4a2" fillOpacity="0.08" stroke="#7cc4a2" strokeOpacity="0.5" strokeWidth="1.5" />
      <Box x={-0.95} y={-0.6} z={0.12} w={1.9} d={1.2} h={0.4} top="#cfddd7" left="#a2b8ae" right="#859f93" />
      <Box x={-0.7} y={-0.45} z={0.52} w={1.4} d={0.9} h={0.8} {...CARTONS[2]} />
    </>
  );
});

const AHEAD = [-0.756, 0.655];
const ASIDE = [0.756, 0.655];
const SHOULDERS = (Math.atan2(ASIDE[1], ASIDE[0]) * 180) / Math.PI;
const offset = (ahead, aside, up) => [AHEAD[0] * ahead + ASIDE[0] * aside, AHEAD[1] * ahead + ASIDE[1] * aside - up];

const Person = memo(function Person({ carries }) {
  return (
    <>
      <ellipse cx="4" cy="2" rx="17" ry="12" fill="#081e14" opacity="0.4" />
      <g fill="none" strokeLinecap="round">
        <polyline data-limb="leg" data-side="-1" stroke="#6d897b" strokeWidth="8" />
        <polyline data-limb="leg" data-side="1" stroke="#8daa9c" strokeWidth="8" />
        <polyline data-limb="arm" data-side="-1" stroke="#ddd3b8" strokeWidth="6.5" />
      </g>
      <g data-limb="body">
        <g transform={`translate(0 -25) rotate(${SHOULDERS.toFixed(1)})`}>
          <ellipse rx="14" ry="9" fill="#f8f2e2" />
          <path d="M-6 -8v16M6 -8v16" stroke="#c4b48a" strokeWidth="3" />
        </g>
        {carries && (
          <>
            <Box x={-0.27} y={0.16} z={0.5} w={0.54} d={0.42} h={0.4} {...KRAFT} />
            <polygon points={points([-0.04, 0.16, 0.9], [0.04, 0.16, 0.9], [0.04, 0.58, 0.9], [-0.04, 0.58, 0.9])} fill="#cfa877" />
          </>
        )}
      </g>
      <g data-limb="head">
        <ellipse cx={AHEAD[0] * 4} cy={-34 + AHEAD[1] * 4} rx="9.5" ry="8.5" fill="#e0a92e" />
        <circle cy="-36" r="9" fill="#ffd45c" />
        <path d={`M${(-AHEAD[0] * 7).toFixed(1)} ${(-36 - AHEAD[1] * 7).toFixed(1)}L${(AHEAD[0] * 7).toFixed(1)} ${(-36 + AHEAD[1] * 7).toFixed(1)}`} stroke="#fff0bd" strokeWidth="2.5" strokeLinecap="round" />
      </g>
      <polyline data-limb="arm" data-side="1" fill="none" stroke="#fdf9ee" strokeWidth="6.5" strokeLinecap="round" />
      <circle data-limb="wrist" r="4.2" fill="currentColor" stroke="#133726" strokeWidth="1.5" />
    </>
  );
});

const CARRY = (side) => [12, side * 13, 15];

function poseLimbs(limbs, { phase = 0, effort = 0, hands = CARRY, look = 0 }) {
  const bob = Math.abs(Math.cos(phase)) * 1.6 * effort;
  let wrist = [0, 0];
  for (const node of limbs) {
    const { limb } = node.dataset;
    const side = Number(node.dataset.side);
    if (limb === 'body') node.setAttribute('transform', `translate(0 ${(-bob).toFixed(2)})`);
    if (limb === 'head') node.setAttribute('transform', `translate(${(-4 * look).toFixed(2)} ${(-bob - 2.5 * look).toFixed(2)})`);
    if (limb === 'leg') {
      const swing = Math.sin(phase) * side * effort;
      const lift = Math.max(0, Math.cos(phase) * side) * effort;
      node.setAttribute('points', text([offset(0, side * 4.5, 17 + bob), offset(swing * 7 + lift * 4, side * 4.5, 10 + lift * 4), offset(swing * 15, side * 4.5, 1 + lift * 5)]));
    }
    if (limb === 'arm') {
      const [ahead, aside, up] = hands(side);
      const end = offset(ahead, aside, up + bob);
      node.setAttribute('points', text([offset(0, side * 12, 26 + bob), offset(ahead * 0.35, side * 15.5, (26 + up) / 2 + bob), end]));
      if (side > 0) wrist = end;
    }
    if (limb === 'wrist') {
      node.setAttribute('cx', wrist[0].toFixed(1));
      node.setAttribute('cy', wrist[1].toFixed(1));
    }
  }
  return wrist;
}

function Pill({ part, width, children }) {
  return (
    <g data-part={part}>
      <rect x={-width / 2} y="-14" width={width} height="28" rx="14" fill="#fff" />
      {children}
    </g>
  );
}

function Layer({ className, children }) {
  return <svg className={className} viewBox={VIEW} preserveAspectRatio="xMidYMid slice">{children}</svg>;
}

export default function WarehouseScene() {
  const root = useRef(null);

  useEffect(() => {
    const el = Object.fromEntries([...root.current.querySelectorAll('[data-part]')].map((n) => [n.dataset.part, n]));
    const limbsOf = (node) => [...node.querySelectorAll('[data-limb]')];
    const limbs = limbsOf(el.person);
    const operator = limbsOf(el.operator);
    const move = (node, [x, y], extra = '') => node.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})${extra}`);
    const resize = (node, r) => {
      const { rx, ry } = ring(r);
      node.setAttribute('rx', rx.toFixed(1));
      node.setAttribute('ry', ry.toFixed(1));
    };
    let level = null;

    const draw = (t) => {
      const { pos: x, speed, accel } = travel(DRIVE, START, t);
      const y = WALK_FROM + t * WALK_SPEED;
      const shown = fade(x, START, START + 1.5) * (1 - fade(x, 11, 13));
      const seen = fade(y, WALK_FROM, WALK_FROM + 0.8) * (1 - fade(y, 4, 5.4));
      const age = levelAge(t);
      const next = levelAt(t);
      if (next !== level) {
        level = next;
        root.current.style.color = COLORS[level];
        el.status.textContent = level;
      }

      for (const name of ['zone', 'vehicle', 'edge']) {
        move(el[name], at(x, 0));
        el[name].style.opacity = shown;
      }
      move(el.label, at(x - 0.7, -0.1, 3.6), ` scale(${(1 + 0.16 * Math.exp(-age * 6) * Math.cos(age * 16)).toFixed(3)})`);
      el.label.style.opacity = shown;
      move(el.cargo, at(Math.max(-0.07, Math.min(0.07, -accel * 0.035)), 0));
      el.strip.style.opacity = level === 'Stopped' ? 0.55 + 0.45 * Math.cos(age * 7) : 1;

      const radius = 1.9 + speed * 0.75;
      resize(el.outer, radius);
      resize(el.edgeRing, radius);
      for (const [name, start] of [['sweep1', 0], ['sweep2', 0.5]]) {
        const u = (t / 2.4 + start) % 1;
        resize(el[name], radius * u);
        el[name].style.opacity = (1 - u) * 0.7;
      }
      move(el.sight, at(x + 1.05, 0));
      el.sight.style.opacity = shown;
      el.sightArea.setAttribute('points', sightFrom(x + 1.05));

      move(el.back, at(15 - (t / LOOP) * 33, -7.4));

      const { height, since } = ramAt(t);
      const shake = Math.exp(-since * 9) * Math.sin(since * 70) * 1.6;
      move(el.press, [shake * 0.4, shake]);
      move(el.ram, at(0, 0, PRESS.bed + 0.04 + height * 0.95));
      el.spark.style.opacity = Math.exp(-since * 5) * 0.9;
      for (let i = 0; i < 2; i++) {
        const angle = -(t / LOOP) * 16 * Math.PI + (i * Math.PI) / 2;
        const [a, b] = [wheelPoint(angle, WHEEL.r * 0.8), wheelPoint(angle + Math.PI, WHEEL.r * 0.8)];
        for (const [name, value] of [['x1', a[0]], ['y1', a[1]], ['x2', b[0]], ['y2', b[1]]]) el[`spoke${i}`].setAttribute(name, value.toFixed(1));
      }
      SOUND.forEach((_, i) => {
        const age = since - i * 0.13;
        el[`sound${i}`].style.opacity = age < 0 ? 0 : Math.exp(-age * 1.8) * (1 - i * 0.12);
      });
      move(el.loud, at(-2.75, -2.8, 5.9), ` scale(${(1 + 0.08 * Math.exp(-since * 8)).toFixed(3)})`);

      const work = (t / CYCLE) * 2 * Math.PI;
      poseLimbs(operator, { hands: (side) => [19 + Math.sin(work * 2 + side) * 4, side * (9 + Math.cos(work * 2) * 4), 18 + Math.max(0, Math.sin(work * 2 + side * 1.3)) * 6], look: Math.sin(work) * 0.5 });
      move(el.rollers, at(-((t * BELT_SPEED) % 0.3), 0));
      const { tip, joints } = armAt(t);
      for (let i = 0; i < 7; i++) {
        const spot = i < 4 ? cartonAt(i, t, tip) : [PICK[0] + (i * CYCLE + PICK_AT - t) * BELT_SPEED, PICK[1], PICK[2]];
        move(el[`carton${i}`], at(...spot));
        el[`carton${i}`].style.opacity = spot[0] > 8.6 ? 0 : 1;
      }
      el.stack.style.opacity = 1 - fade(t, LOOP - 0.7, LOOP - 0.1);
      const arm = joints.map((j) => at(...j));
      el.armEdge.setAttribute('points', text(arm.slice(0, 3)));
      el.armBody.setAttribute('points', text(arm.slice(0, 3)));
      el.armShade.setAttribute('points', text(arm));
      for (let i = 0; i < 3; i++) move(el[`joint${i}`], arm[i]);

      const person = at(WALK_X, y);
      const reach = poseLimbs(limbs, { phase: (y - WALK_FROM) * 4.5, effort: 1 });
      const hand = reach.map((n) => n * PERSON_SCALE);
      move(el.person, person, ` scale(${PERSON_SCALE})`);
      move(el.band, [person[0] + hand[0], person[1] + hand[1]]);
      el.person.style.opacity = seen;
      el.band.style.opacity = level === 'Running' ? 0 : seen;

      const blind = fade(t, 1, 1.4) * (1 - fade(y, -2.9, -2.5));
      el.blind.style.opacity = blind;
      el.blindLabel.style.opacity = blind;

      const linked = fade(t, SLOW_AT - 0.25, SLOW_AT + 0.15) * (1 - fade(y, 2, 2.8));
      el.link.style.opacity = linked;
      if (linked > 0) {
        const a = at(x + 0.85, 0, 0.5);
        const b = [person[0] + hand[0], person[1] + hand[1]];
        for (const [name, value] of [['x1', a[0]], ['y1', a[1]], ['x2', b[0]], ['y2', b[1]]]) el.beam.setAttribute(name, value.toFixed(1));
        el.beam.setAttribute('stroke-dashoffset', (t * 26).toFixed(1));
        el.distance.style.opacity = fade(Math.hypot(b[0] - a[0], b[1] - a[1]), 115, 140);
        move(el.distance, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        el.metres.textContent = `${Math.hypot(x + 1.05 - WALK_X, y).toFixed(1)} m`;
      }
    };

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      draw(STOP_AT + 0.6);
      return;
    }
    draw(0);
    let frame;
    const start = performance.now();
    const tick = (now) => {
      draw((Math.max(0, now - start) / 1000) % LOOP);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={root} className="scene" aria-hidden="true">
      <Layer>
        <defs>
          <radialGradient id="scene-sight" gradientUnits="userSpaceOnUse" cx="0" cy="0" r={SIGHT * K}>
            <stop stopColor="#d6fae9" stopOpacity="0.38" />
            <stop offset="1" stopColor="#d6fae9" stopOpacity="0.03" />
          </radialGradient>
          <pattern id="scene-hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <rect width="5" height="12" fill="currentColor" />
          </pattern>
        </defs>
        <Floor />
        <g data-part="blind">
          <polygon points={points([-GAP, -4.5], [GAP, -4.5], [GAP, -1.6], [-GAP, -1.6])} fill="url(#scene-hatch)" opacity="0.28" />
        </g>
        <g data-part="zone">
          <ellipse data-part="outer" fill="currentColor" fillOpacity="0.16" />
          <ellipse data-part="sweep1" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <ellipse data-part="sweep2" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </g>
        <g data-part="sight"><polygon data-part="sightArea" fill="url(#scene-sight)" /></g>
      </Layer>
      <Layer className="scene-racks"><Racks /></Layer>
      <Layer>
        <g data-part="back"><BackVehicle /></g>
        <Press />
        <g data-part="edge"><ellipse data-part="edgeRing" fill="none" stroke="currentColor" strokeWidth="2" /></g>
        <Factory />
        <g fill="none" stroke="#fff3cf" strokeWidth="4.5" strokeLinecap="round">
          {SOUND.map((r, i) => <polyline key={r} data-part={`sound${i}`} points={soundArc(r)} />)}
        </g>
        <g data-part="vehicle"><Vehicle /></g>
        <g data-part="person"><Person carries /></g>
        <g data-part="link">
          <line data-part="beam" stroke="currentColor" strokeWidth="2.5" strokeDasharray="5 6" strokeLinecap="round" />
          <g data-part="distance">
            <rect x="-25" y="-12" width="50" height="24" rx="12" fill="#0d271b" />
            <text data-part="metres" y="4.5" textAnchor="middle" fill="#fff" />
          </g>
        </g>
        <g data-part="band">
          <circle className="scene-pulse" r="13" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle className="scene-pulse late" r="13" fill="none" stroke="currentColor" strokeWidth="2" />
        </g>
        <g transform={`translate(${at(GAP + 1.1, -4.1, 3.2).map((n) => n.toFixed(1)).join(' ')})`}>
          <Pill part="blindLabel" width={88}><text y="4.8" textAnchor="middle" fill="#12261d">Blind spot</text></Pill>
        </g>
        <g data-part="loud">
          <rect x="-39" y="-14" width="78" height="28" rx="14" fill="#17261f" />
          <path d="M-28 -3.5h3.5l5 -4v15l-5 -4h-3.5zM-15.5 -3.5q3 3.5 0 7M-12.5 -6q5 6 0 12" fill="none" stroke="#ffd45c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <text x="-5" y="4.8" fill="#fff">95 dB</text>
        </g>
        <Pill part="label" width={96}>
          <circle cx="-31" r="4.5" fill="currentColor" />
          <text data-part="status" x="-20" y="4.8" fill="#12261d" />
        </Pill>
      </Layer>
    </div>
  );
}

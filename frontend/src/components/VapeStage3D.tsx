"use client";

/**
 * Interactive 3D vape. Loads /models/vape.glb, auto-orients and normalises it,
 * then reflects the user's taper state:
 *   • remainingPct    -> display panel + rim light: emerald > 50, amber 20–50, pulsing crimson < 20
 *   • burnPaceStatus  -> "overusing" adds a hurried crimson pulse at the mouthpiece
 *   • puff            -> recoil spring, glow ring, vapor wisps when puffs are logged
 *   • focus key       -> eased camera orbit to the part of the vape whose section is open
 */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import { Component, Suspense, forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { SECTIONS, type FocusKey, type SectionKey } from "@/lib/focus";
import { ledHex } from "@/lib/led";

export const MODEL_URL = "/models/vape.glb";
const SIGNAL = new THREE.Color("#ff4d2d");
const V = () => new THREE.Vector3();

export interface PuffSignal {
  id: number;
  durations: number[];
  binge: boolean;
}

export type BurnPaceStatus = "on_pace" | "overusing";

export interface StageProps {
  remainingPct: number;
  burnPaceStatus: BurnPaceStatus;
  cravingActive?: boolean;
  focus: FocusKey;
  puff: PuffSignal | null;
  onReady?: () => void;
  onSelect: (k: SectionKey) => void;
  showLabels: boolean;
  /** Pixels of the canvas covered by the section panel on the right; the model re-centres in the rest. */
  viewShift?: number;
  /** Stop rendering (a sheet covers the stage): saves GPU and memory while typing in forms. */
  paused?: boolean;
}


// --------------------------------------------------------------------------- //
// Model normalisation: longest axis -> Y, mouthpiece up, height 2.4 units
// --------------------------------------------------------------------------- //
interface Rig {
  center: THREE.Vector3;
  mouth: THREE.Vector3;
  mouthSize: THREE.Vector3;
  front: THREE.Vector3;
  right: THREE.Vector3;
  bottom: number;
  panel: THREE.Vector3; // centre of the front display
  halfW: number; // half the body width along `right`
}

const HEIGHT = 2.4;

function buildModel(scene: THREE.Object3D) {
  const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
  const root = scene.clone(true);
  const orient = new THREE.Group();
  orient.add(root);
  orient.updateMatrixWorld(true);

  const size = box(orient).getSize(V());
  if (size.x > size.y && size.x >= size.z) orient.rotation.z = Math.PI / 2;
  else if (size.z > size.y && size.z > size.x) orient.rotation.x = -Math.PI / 2;
  orient.updateMatrixWorld(true);

  const mouthNode = root.getObjectByName("Object_6");
  let body = box(orient);
  if (mouthNode && box(mouthNode).getCenter(V()).y < body.getCenter(V()).y) {
    orient.rotation.x += Math.PI; // mouthpiece must point up
    orient.updateMatrixWorld(true);
    body = box(orient);
  }

  const outer = new THREE.Group();
  outer.add(orient);
  const s = HEIGHT / body.getSize(V()).y;
  outer.scale.setScalar(s);
  outer.position.copy(body.getCenter(V()).multiplyScalar(-s));
  outer.updateMatrixWorld(true);

  const bodyBox = box(outer);
  const center = bodyBox.getCenter(V());
  const mBox = mouthNode ? box(mouthNode) : null;
  const mouth = mBox ? new THREE.Vector3(mBox.getCenter(V()).x, mBox.max.y, mBox.getCenter(V()).z) : new THREE.Vector3(0, bodyBox.max.y, 0);
  const mouthSize = mBox?.getSize(V()) ?? new THREE.Vector3(0.36, 0.25, 0.36);

  const panel = root.getObjectByName("Object_10") as THREE.Mesh | undefined;
  const front = panel ? box(panel).getCenter(V()).sub(center).setY(0) : new THREE.Vector3(0, 0, 1);
  if (front.lengthSq() < 1e-6) front.set(0, 0, 1);
  front.normalize();
  const right = V().crossVectors(new THREE.Vector3(0, 1, 0), front).normalize();

  let panelMaterial: THREE.MeshStandardMaterial | null = null;
  outer.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    mat.envMapIntensity = 1.1;
    if (o === panel) {
      // The front panel doubles as the hardware status LED.
      mat.emissive = new THREE.Color("#18e08f");
      mat.emissiveMap = mat.map;
      mat.emissiveIntensity = 0.6;
      mat.toneMapped = false;
      panelMaterial = mat;
    }
    m.material = mat;
  });

  const bodySize = bodyBox.getSize(V());
  const halfW = (Math.abs(right.x) * bodySize.x + Math.abs(right.z) * bodySize.z) / 2;
  const panelPos = panel ? box(panel).getCenter(V()) : center.clone().add(front.clone().multiplyScalar(0.3)).setY(center.y - 0.5);
  const rig: Rig = { center, mouth, mouthSize, front, right, bottom: bodyBox.min.y, panel: panelPos, halfW };
  return { object: outer, rig, panelMaterial: panelMaterial as THREE.MeshStandardMaterial | null };
}

/** Thin tube tracing an ellipse (the mouthpiece's footprint) in the XZ plane. */
function ellipseTube(rx: number, rz: number, tube: number) {
  const pts = Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * rx, 0, Math.sin(a) * rz);
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 192, tube, 12, true);
}

// --------------------------------------------------------------------------- //
// Vapor: pooled points with a soft-sprite shader (per-particle size + alpha)
// --------------------------------------------------------------------------- //
interface VaporHandle {
  spawn: (origin: THREE.Vector3, durationMs: number, binge: boolean) => void;
}

const MAX_P = 900;

const Vapor = forwardRef<VaporHandle>(function Vapor(_, ref) {
  const { gl } = useThree();
  const sim = useMemo(
    () => ({
      pos: new Float32Array(MAX_P * 3),
      vel: new Float32Array(MAX_P * 3),
      age: new Float32Array(MAX_P).fill(1e9),
      life: new Float32Array(MAX_P).fill(1),
      size0: new Float32Array(MAX_P),
      alpha: new Float32Array(MAX_P),
      size: new Float32Array(MAX_P),
      seed: new Float32Array(MAX_P).map(() => Math.random() * 100),
      cursor: 0,
    }),
    [],
  );
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(sim.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(sim.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(sim.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
    return g;
  }, [sim]);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uScale: { value: gl.getPixelRatio() * 540 } },
        vertexShader: /* glsl */ `
          attribute float aAlpha; attribute float aSize; uniform float uScale; varying float vAlpha;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = aSize * uScale / -mv.z;
            vAlpha = aAlpha;
          }`,
        fragmentShader: /* glsl */ `
          varying float vAlpha;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, d);
            gl_FragColor = vec4(vec3(0.93, 0.93, 0.95), a * a * vAlpha);
          }`,
      }),
    [gl],
  );

  useImperativeHandle(ref, () => ({
    spawn(origin, durationMs, binge) {
      const strength = THREE.MathUtils.clamp(durationMs / 2800, 0.4, 2.6);
      const n = Math.round(THREE.MathUtils.clamp(durationMs / 45, 14, 110));
      for (let k = 0; k < n; k++) {
        const i = sim.cursor;
        sim.cursor = (sim.cursor + 1) % MAX_P;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.04;
        sim.pos.set([origin.x + (Math.random() - 0.5) * 0.3, origin.y + Math.random() * 0.04, origin.z + Math.sin(a) * r], i * 3);
        const up = (0.28 + Math.random() * 0.4) * (0.7 + 0.3 * strength);
        const lat = 0.05 + 0.06 * strength;
        sim.vel.set([Math.cos(a) * lat * Math.random(), up, Math.sin(a) * lat * Math.random()], i * 3);
        sim.age[i] = -Math.random() * (durationMs / 1000) * 0.6; // stagger across the draw
        sim.life[i] = 2.2 + Math.random() * 1.8 + (binge ? 0.6 : 0);
        sim.size0[i] = 0.07 + Math.random() * 0.09 * strength;
      }
    },
  }));

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const d = Math.min(dt, 0.05);
    for (let i = 0; i < MAX_P; i++) {
      sim.age[i] += d;
      const age = sim.age[i];
      const life = sim.life[i];
      if (age < 0 || age > life) {
        sim.alpha[i] = 0;
        continue;
      }
      const u = age / life;
      const j = i * 3;
      const s = sim.seed[i];
      // buoyant rise that slows, with a lazy curl drift
      sim.vel[j + 1] *= 1 - 0.35 * d;
      sim.pos[j] += (sim.vel[j] + Math.sin(t * 0.9 + s) * 0.06 * u) * d;
      sim.pos[j + 1] += sim.vel[j + 1] * d;
      sim.pos[j + 2] += (sim.vel[j + 2] + Math.cos(t * 0.7 + s) * 0.06 * u) * d;
      sim.size[i] = sim.size0[i] * (1 + 6 * Math.sqrt(u));
      sim.alpha[i] = Math.min(1, age * 5) * (1 - u) * (1 - u) * 0.8;
    }
    geom.attributes.position.needsUpdate = true;
    geom.attributes.aAlpha.needsUpdate = true;
    geom.attributes.aSize.needsUpdate = true;
  });

  return <points geometry={geom} material={mat} frustumCulled={false} />;
});

// --------------------------------------------------------------------------- //
// Device: model + glow ring + LED + recoil
// --------------------------------------------------------------------------- //
function Device({
  remainingPct,
  burnPaceStatus,
  cravingActive = false,
  puff,
  onRig,
  focus,
  onSelect,
  showLabels,
}: Omit<StageProps, "onReady"> & { onRig: (r: Rig) => void }) {
  const { scene } = useGLTF(MODEL_URL);
  const { object, rig, panelMaterial } = useMemo(() => buildModel(scene), [scene]);
  const group = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const ring2 = useRef<THREE.Mesh>(null);
  const mouthLight = useRef<THREE.PointLight>(null);
  const rimLight = useRef<THREE.PointLight>(null);
  const vapor = useRef<VaporHandle>(null);
  const fx = useRef({ ang: 0, vel: 0, roll: 0, rollVel: 0, glow: 0 });
  const led = useMemo(() => new THREE.Color(), []);
  const ringColor = useMemo(() => new THREE.Color(), []);
  const ringGeoms = useMemo(() => {
    const rx = rig.mouthSize.x / 2 + 0.03;
    const rz = rig.mouthSize.z / 2 + 0.03;
    return [ellipseTube(rx, rz, 0.007), ellipseTube(rx + 0.025, rz + 0.025, 0.014)];
  }, [rig]);

  useEffect(() => onRig(rig), [rig, onRig]);

  // Play a puff signal as a short sequence of draws.
  useEffect(() => {
    if (!puff || puff.durations.length === 0) return;
    const timers = puff.durations.slice(0, 16).map((d, i) =>
      setTimeout(() => {
        const k = THREE.MathUtils.clamp(d / 3000, 0.5, 1.8);
        fx.current.vel -= 1.2 * k * (puff.binge ? 1.2 : 1);
        fx.current.rollVel += (Math.random() - 0.5) * 1.2 * k;
        fx.current.glow = Math.min(1.6, fx.current.glow + 0.9 * k);
        if (group.current && vapor.current) {
          const world = rig.mouth.clone().add(new THREE.Vector3(0, 0.02, 0)).applyMatrix4(group.current.matrixWorld);
          vapor.current.spawn(world, d, puff.binge);
        }
      }, i * (puff.binge ? 260 : 0)),
    );
    return () => timers.forEach(clearTimeout);
  }, [puff, rig]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const d = Math.min(dt, 0.05);
    const f = fx.current;
    // damped springs for recoil tilt (pitch) + small roll
    f.vel += (-38 * f.ang - 6.5 * f.vel) * d;
    f.ang += f.vel * d;
    f.rollVel += (-30 * f.roll - 6 * f.rollVel) * d;
    f.roll += f.rollVel * d;
    f.glow *= Math.exp(-d * 1.8);

    if (group.current) {
      group.current.position.y = Math.sin(t * 1.05) * 0.05; // idle float
      group.current.rotation.set(f.ang * 0.18 + Math.sin(t * 0.6) * 0.015, Math.sin(t * 0.3) * 0.08, f.roll * 0.1);
    }

    // LED / rim light by how much is left; crimson pulses when nearly empty.
    led.set(ledHex(remainingPct));
    const critical = remainingPct < 20;
    const overusing = burnPaceStatus === "overusing";
    const crave = cravingActive ? 0.75 + 0.25 * Math.sin(t * 2.4) : 1;
    const pulse = critical ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 6)) : 1;
    const ledLevel = (cravingActive ? 1.3 : 0.6) * pulse * crave;
    if (panelMaterial) {
      panelMaterial.emissive.copy(led);
      panelMaterial.emissiveIntensity = ledLevel;
    }
    if (rimLight.current) {
      rimLight.current.color.copy(led);
      rimLight.current.intensity = (cravingActive ? 9 : 5) * pulse * crave;
    }

    // Mouthpiece ring: a hurried pulse when burning too fast, flares on puffs.
    const hurry = overusing ? 0.18 + 0.18 * Math.max(0, Math.sin(t * 4.2)) : 0;
    const crav = cravingActive ? 0.22 + 0.12 * Math.sin(t * 2.4) : 0;
    const g = Math.min(1.4, Math.max(hurry, crav) + f.glow);
    ringColor.copy(SIGNAL);
    for (const r of [ring.current, ring2.current]) {
      if (!r) continue;
      const m = r.material as THREE.MeshBasicMaterial;
      m.opacity = g * (r === ring.current ? 0.9 : 0.28);
      m.color.copy(ringColor);
    }
    if (ring2.current) ring2.current.scale.set(1 + f.glow * 0.06, 1, 1 + f.glow * 0.12);
    if (mouthLight.current) {
      mouthLight.current.intensity = g * 7;
      mouthLight.current.color.copy(ringColor);
    }
  });

  const ringY = rig.mouth.y - rig.mouthSize.y * 0.8; // seated at the base of the mouthpiece
  return (
    <>
      <group ref={group}>
        <primitive object={object} />
        {showLabels && <Hotspots rig={rig} focus={focus} onSelect={onSelect} />}
        <mesh ref={ring} position={[rig.mouth.x, ringY, rig.mouth.z]} geometry={ringGeoms[0]}>
          <meshBasicMaterial color={SIGNAL} transparent opacity={0} toneMapped={false} blending={THREE.AdditiveBlending} depthWrite={false} />
        </mesh>
        <mesh ref={ring2} position={[rig.mouth.x, ringY, rig.mouth.z]} geometry={ringGeoms[1]}>
          <meshBasicMaterial color={SIGNAL} transparent opacity={0} toneMapped={false} blending={THREE.AdditiveBlending} depthWrite={false} />
        </mesh>
        <pointLight ref={mouthLight} position={[rig.mouth.x, rig.mouth.y + 0.15, rig.mouth.z]} color={SIGNAL} intensity={0} distance={2.2} decay={2} />
        <pointLight
          ref={rimLight}
          position={rig.front.clone().multiplyScalar(-1.1).add(rig.right.clone().multiplyScalar(0.9)).setY(rig.center.y + 0.3).toArray()}
          intensity={5}
          distance={4}
          decay={2}
        />
      </group>
      <Vapor ref={vapor} />
      <ContactShadows position={[0, rig.bottom - 0.12, 0]} opacity={0.55} scale={7} blur={2.6} far={3} resolution={512} color="#000000" />
    </>
  );
}

// --------------------------------------------------------------------------- //
// Clickable section labels pinned to parts of the device
// --------------------------------------------------------------------------- //
const HOTSPOT_ANCHORS: Record<SectionKey, { side: "left" | "right"; at: (r: Rig) => THREE.Vector3 }> = {
  // mouthpiece: what you breathe in
  lung: { side: "right", at: (r) => r.mouth.clone().add(new THREE.Vector3(0, 0.02, 0)).add(r.right.clone().multiplyScalar(r.mouthSize.x * 0.35)) },
  // right side of the body
  relapse: { side: "right", at: (r) => r.center.clone().add(r.right.clone().multiplyScalar(r.halfW + 0.02)).add(new THREE.Vector3(0, 0.35, 0)) },
  // left side of the body
  cohort: { side: "left", at: (r) => r.center.clone().add(r.right.clone().multiplyScalar(-(r.halfW + 0.02))).add(new THREE.Vector3(0, 0.05, 0)) },
  // the front display shows battery + liquid
  runout: { side: "left", at: (r) => r.panel.clone().add(r.front.clone().multiplyScalar(0.04)).add(r.right.clone().multiplyScalar(-0.15)) },
};

function Hotspots({ rig, focus, onSelect }: { rig: Rig; focus: FocusKey; onSelect: (k: SectionKey) => void }) {
  return (
    <>
      {SECTIONS.map((s) => {
        const a = HOTSPOT_ANCHORS[s.key];
        const active = focus === s.key;
        const idle = focus === "overview";
        return (
          <Html key={s.key} position={a.at(rig)} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className="relative h-0 w-0">
              <div
                className={`absolute top-0 flex -translate-y-1/2 items-center transition-opacity duration-300 ${
                  a.side === "right" ? "left-0 -translate-x-[6px]" : "right-0 translate-x-[6px] flex-row-reverse"
                } ${!idle && !active ? "opacity-55 hover:opacity-100" : "opacity-100"}`}
              >
                <span className="relative flex h-3 w-3 shrink-0">
                  {idle && <span className="absolute inset-0 animate-ping rounded-full bg-signal opacity-60" />}
                  <span className={`relative h-3 w-3 rounded-full border-2 ${active ? "border-signal bg-signal" : "border-paper bg-ink"}`} />
                </span>
                <span className={`h-px w-4 shrink-0 sm:w-7 ${active ? "bg-signal" : "bg-paper/60"}`} />
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(s.key);
                  }}
                  className={`pointer-events-auto flex items-center gap-2 border px-2 py-1.5 font-mono text-[10.5px] tracking-[0.06em] sm:px-3 sm:py-2 sm:text-[11.5px] sm:tracking-[0.08em] whitespace-nowrap uppercase shadow-lg shadow-black/50 backdrop-blur-sm transition-colors ${
                    active ? "border-signal bg-signal text-ink" : "border-white/25 bg-ink/80 text-paper hover:border-signal hover:bg-signal hover:text-ink"
                  }`}
                >
                  <span className={`hidden sm:inline ${active ? "text-ink/70" : "text-signal"}`}>{s.n}</span>
                  <span className="sm:hidden">{s.short}</span>
                  <span className="hidden sm:inline">{s.label}</span>
                </button>
              </div>
            </div>
          </Html>
        );
      })}
    </>
  );
}

// --------------------------------------------------------------------------- //
// Camera presets + damped lerp
// --------------------------------------------------------------------------- //
function presets(r: Rig): Record<FocusKey, { pos: THREE.Vector3; target: THREE.Vector3 }> {
  const P = (f: number, rt: number, up: number, base = r.center) =>
    base.clone().add(r.front.clone().multiplyScalar(f)).add(r.right.clone().multiplyScalar(rt)).add(new THREE.Vector3(0, up, 0));
  return {
    overview: { pos: P(7.2, 2.6, 1.1), target: r.center.clone().add(new THREE.Vector3(0, 0.1, 0)) },
    lung: { pos: P(6.4, 2.0, 0.6, r.mouth), target: r.mouth.clone().add(new THREE.Vector3(0, -0.85, 0)) },
    relapse: { pos: P(2.2, 6.2, 0.7), target: r.center.clone() },
    cohort: { pos: P(4.2, -4.8, 2.2), target: r.center.clone() },
    runout: { pos: P(5.6, -1.2, 0.5, r.panel), target: r.panel.clone().add(new THREE.Vector3(0, 0.55, 0)) },
  };
}

type Controls = THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3 };

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const TWEEN_S = 1.15;

/**
 * Moves between camera presets along an eased orbit around the model (not a straight
 * line through it), and slides the framing sideways with a projection offset when the
 * section panel covers part of the canvas. The canvas itself never resizes, so nothing jumps.
 */
function CameraRig({ focus, rig, viewShift }: { focus: FocusKey; rig: Rig | null; viewShift: number }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const size = useThree((s) => s.size);
  // Narrow (phone) stages: back the camera off so the side labels stay on screen.
  const aspect = size.width / Math.max(1, size.height);
  const pullBack = aspect < 1.15 ? Math.min(2, 1.2 / Math.max(aspect, 0.4)) : 1;

  const tween = useRef<{
    t: number;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    from: THREE.Spherical;
    to: THREE.Spherical;
  } | null>(null);
  const placed = useRef(false);
  const shift = useRef(0);
  const tmp = useMemo(() => ({ off: new THREE.Vector3(), sph: new THREE.Spherical() }), []);

  useEffect(() => {
    if (!rig || !controls) return;
    const base = presets(rig)[focus];
    const target = base.target.clone();
    const pos = target.clone().add(base.pos.clone().sub(target).multiplyScalar(pullBack));
    if (!placed.current) {
      camera.position.copy(pos); // first frame: no swoop
      controls.target.copy(target);
      placed.current = true;
      return;
    }
    const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const to = new THREE.Spherical().setFromVector3(pos.clone().sub(target));
    // Shortest way round the model.
    let d = to.theta - from.theta;
    d = ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
    to.theta = from.theta + d;
    tween.current = { t: 0, fromTarget: controls.target.clone(), toTarget: target, from, to };
  }, [focus, rig, camera, controls, pullBack]);

  useEffect(() => {
    if (!controls) return;
    const cancel = () => (tween.current = null); // user grabbed the model
    controls.addEventListener("start", cancel);
    return () => controls.removeEventListener("start", cancel);
  }, [controls]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 1 / 30);

    // Slide the framing so the model stays centred in the visible part of the canvas.
    const goalShift = viewShift / 2;
    if (Math.abs(goalShift - shift.current) > 0.25 || (shift.current !== 0 && camera.view?.fullWidth !== size.width)) {
      shift.current += (goalShift - shift.current) * (1 - Math.exp(-step * 7));
      if (Math.abs(goalShift - shift.current) <= 0.25) shift.current = goalShift;
      if (shift.current === 0) camera.clearViewOffset();
      else camera.setViewOffset(size.width, size.height, shift.current, 0, size.width, size.height);
    }

    const tw = tween.current;
    if (!tw || !controls) return;
    tw.t = Math.min(1, tw.t + step / TWEEN_S);
    const e = easeInOut(tw.t);
    controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
    tmp.sph.set(
      THREE.MathUtils.lerp(tw.from.radius, tw.to.radius, e),
      THREE.MathUtils.lerp(tw.from.phi, tw.to.phi, e),
      THREE.MathUtils.lerp(tw.from.theta, tw.to.theta, e),
    );
    camera.position.copy(controls.target).add(tmp.off.setFromSpherical(tmp.sph));
    if (tw.t >= 1) tween.current = null;
  });
  return null;
}

// --------------------------------------------------------------------------- //
// Environment with an offline fallback (preset HDR is fetched from a CDN)
// --------------------------------------------------------------------------- //
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function StudioLights() {
  return (
    <Environment resolution={256}>
      <Lightformer intensity={2.2} position={[0, 5, -2]} scale={[10, 4, 1]} />
      <Lightformer intensity={1.4} rotation-y={Math.PI / 2} position={[-5, 1, 0]} scale={[10, 2, 1]} />
      <Lightformer intensity={1.1} rotation-y={-Math.PI / 2} position={[5, 1, 0]} scale={[10, 2, 1]} />
      <Lightformer intensity={0.6} color="#ff4d2d" position={[0, -2, 4]} scale={[4, 1, 1]} />
    </Environment>
  );
}

function ReadySignal({ onReady }: { onReady?: () => void }) {
  useEffect(() => onReady?.(), [onReady]);
  return null;
}

export default function VapeStage3D({ onReady, focus, viewShift = 0, paused = false, ...device }: StageProps) {
  const [rig, setRig] = useState<Rig | null>(null);
  const onRig = useCallback((r: Rig) => setRig((cur) => (cur === r ? cur : r)), []);
  return (
    <Canvas frameloop={paused ? "never" : "always"} dpr={[1, 2]} camera={{ fov: 30, position: [4.5, 1.4, 6.5], near: 0.05, far: 100 }} gl={{ antialias: true, alpha: true }}>
      <ambientLight intensity={0.15} />
      <directionalLight position={[3, 6, 4]} intensity={0.8} />
      <Fallback fallback={<StudioLights />}>
        <Suspense fallback={<StudioLights />}>
          <Environment preset="city" environmentIntensity={0.85} />
        </Suspense>
      </Fallback>
      <Suspense fallback={null}>
        <Device {...device} focus={focus} onRig={onRig} />
        <ReadySignal onReady={onReady} />
      </Suspense>
      <OrbitControls makeDefault enablePan={false} enableDamping dampingFactor={0.08} minDistance={1.4} maxDistance={11} rotateSpeed={0.7} zoomSpeed={0.6} />
      <CameraRig focus={focus} rig={rig} viewShift={viewShift} />
    </Canvas>
  );
}

useGLTF.preload(MODEL_URL);

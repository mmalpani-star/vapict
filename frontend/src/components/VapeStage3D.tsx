"use client";

/**
 * Interactive 3D hero. Loads /models/vape.glb, auto-orients and normalises it,
 * then binds it to live ML/BLE state:
 *   • puff / binge  -> recoil spring, mouthpiece glow ring + light, vapor wisps
 *   • battery %     -> LED panel + rim light: emerald > 50, amber 20–50, pulsing crimson < 20
 *   • craving window active -> stronger, breathing glow
 *   • focus key     -> damped camera lerp to a per-module preset
 */
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import { Component, Suspense, forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import type { FocusKey } from "@/lib/focus";
import { ledHex } from "@/lib/led";

export const MODEL_URL = "/models/vape.glb";
const SIGNAL = new THREE.Color("#ff4d2d");
const V = () => new THREE.Vector3();

export interface PuffSignal {
  id: number;
  durations: number[];
  binge: boolean;
}

export interface StageProps {
  batteryPct: number;
  cravingActive: boolean;
  focus: FocusKey;
  puff: PuffSignal | null;
  onReady?: () => void;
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

  const rig: Rig = { center, mouth, mouthSize, front, right, bottom: bodyBox.min.y };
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
function Device({ batteryPct, cravingActive, puff, onRig }: Omit<StageProps, "focus" | "onReady"> & { onRig: (r: Rig) => void }) {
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
      group.current.position.y = Math.sin(t * 1.05) * 0.05; // idle levitation
      group.current.rotation.set(f.ang * 0.18 + Math.sin(t * 0.6) * 0.015, Math.sin(t * 0.3) * 0.08, f.roll * 0.1);
    }

    // LED / rim light: emerald > 50, amber 20–50, pulsing crimson < 20
    led.set(ledHex(batteryPct));
    const critical = batteryPct < 20;
    const breathe = cravingActive ? 0.75 + 0.25 * Math.sin(t * 2.4) : 1;
    const pulse = critical ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 6)) : 1;
    if (panelMaterial) {
      panelMaterial.emissive.copy(led);
      panelMaterial.emissiveIntensity = (cravingActive ? 1.3 : 0.6) * pulse * breathe;
    }
    if (rimLight.current) {
      rimLight.current.color.copy(led);
      rimLight.current.intensity = (cravingActive ? 9 : 5) * pulse * breathe;
    }

    // mouthpiece glow ring: idle glints during a craving window, flares on puffs
    const base = cravingActive ? 0.22 + 0.12 * Math.sin(t * 2.4) : 0.0;
    const g = Math.min(1.4, base + f.glow);
    for (const r of [ring.current, ring2.current]) {
      if (!r) continue;
      (r.material as THREE.MeshBasicMaterial).opacity = g * (r === ring.current ? 0.9 : 0.28);
    }
    if (ring2.current) ring2.current.scale.set(1 + f.glow * 0.06, 1, 1 + f.glow * 0.12);
    if (mouthLight.current) mouthLight.current.intensity = g * 7;
  });

  const ringY = rig.mouth.y - rig.mouthSize.y * 0.8; // seated at the base of the mouthpiece
  return (
    <>
      <group ref={group}>
        <primitive object={object} />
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
// Camera presets + damped lerp
// --------------------------------------------------------------------------- //
function presets(r: Rig): Record<FocusKey, { pos: THREE.Vector3; target: THREE.Vector3 }> {
  const P = (f: number, rt: number, up: number, base = r.center) =>
    base.clone().add(r.front.clone().multiplyScalar(f)).add(r.right.clone().multiplyScalar(rt)).add(new THREE.Vector3(0, up, 0));
  return {
    overview: { pos: P(7.0, 2.7, 1.1), target: r.center.clone().add(new THREE.Vector3(0, 0.1, 0)) },
    lung: { pos: P(3.3, 1.5, 0.9, r.mouth), target: r.mouth.clone().add(new THREE.Vector3(0, -0.45, 0)) },
    relapse: { pos: P(1.2, 6.4, 0.6), target: r.center.clone() },
    runout: { pos: P(2.2, 0.6, 6.4), target: r.center.clone() },
    cohort: { pos: P(4.4, 4.4, 4.4), target: r.center.clone() },
    news: { pos: P(5.4, -2.2, -1.1), target: r.center.clone().add(new THREE.Vector3(0, 0.4, 0)) },
  };
}

type Controls = THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3 };

function CameraRig({ focus, rig }: { focus: FocusKey; rig: Rig | null }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const placed = useRef(false);

  useEffect(() => {
    if (!rig) return;
    const p = presets(rig)[focus];
    if (!placed.current && controls) {
      camera.position.copy(p.pos); // first frame: no swoop
      controls.target.copy(p.target);
      placed.current = true;
      return;
    }
    goal.current = { pos: p.pos.clone(), target: p.target.clone() };
  }, [focus, rig, camera, controls]);

  useEffect(() => {
    if (!controls) return;
    const cancel = () => (goal.current = null); // user grabbed the model
    controls.addEventListener("start", cancel);
    return () => controls.removeEventListener("start", cancel);
  }, [controls]);

  useFrame((_, dt) => {
    if (!goal.current || !controls) return;
    const k = 1 - Math.exp(-Math.min(dt, 0.05) * 3.4);
    camera.position.lerp(goal.current.pos, k);
    controls.target.lerp(goal.current.target, k);
    if (camera.position.distanceTo(goal.current.pos) < 0.005) goal.current = null;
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

export default function VapeStage3D({ batteryPct, cravingActive, focus, puff, onReady }: StageProps) {
  const [rig, setRig] = useState<Rig | null>(null);
  const onRig = useCallback((r: Rig) => setRig((cur) => (cur === r ? cur : r)), []);
  return (
    <Canvas dpr={[1, 2]} camera={{ fov: 30, position: [4.5, 1.4, 6.5], near: 0.05, far: 100 }} gl={{ antialias: true, alpha: true }}>
      <ambientLight intensity={0.15} />
      <directionalLight position={[3, 6, 4]} intensity={0.8} />
      <Fallback fallback={<StudioLights />}>
        <Suspense fallback={<StudioLights />}>
          <Environment preset="city" environmentIntensity={0.85} />
        </Suspense>
      </Fallback>
      <Suspense fallback={null}>
        <Device
          batteryPct={batteryPct}
          cravingActive={cravingActive}
          puff={puff}
          onRig={onRig}
        />
        <ReadySignal onReady={onReady} />
      </Suspense>
      <OrbitControls makeDefault enablePan={false} enableDamping dampingFactor={0.08} minDistance={1.4} maxDistance={11} rotateSpeed={0.7} zoomSpeed={0.6} />
      <CameraRig focus={focus} rig={rig} />
    </Canvas>
  );
}

useGLTF.preload(MODEL_URL);

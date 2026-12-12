"use client";

/**
 * Healthy vs. damaged lungs, side by side, in one small 3D scene.
 *
 * Both use the same model ("Realistic Human Lungs" by neshallads, CC BY 4.0). The
 * model only ships healthy pink tissue, so the damaged copy is tinted in the shader:
 * the tissue is dulled toward grey-brown, then mottled with near-black deposits laid
 * out by 3D noise in model space (so the patches follow the surface, not the UV seams).
 */
import { Suspense, useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";

const MODEL_URL = "/models/lungs.glb";

/** 0 = healthy, 1 = heavily damaged. */
function darken(
  material: THREE.MeshStandardMaterial,
  severity: number,
): THREE.MeshStandardMaterial {
  const m = material.clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSeverity = { value: severity };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObjPos;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvObjPos = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vObjPos;
uniform float uSeverity;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int k = 0; k < 5; k++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  vec3 base = diffuseColor.rgb;
  float lum = dot(base, vec3(0.299, 0.587, 0.114));
  // 1) tissue loses its pink: dull grey-brown
  vec3 dull = vec3(lum) * vec3(0.62, 0.55, 0.52);
  vec3 c = mix(base, dull, 0.85 * uSeverity);
  // 2) large dark deposits plus fine black speckle (soot-like)
  float big = fbm(vObjPos * 0.22);
  float fine = fbm(vObjPos * 1.6 + 7.3);
  float patches = smoothstep(0.42 - 0.22 * uSeverity, 0.62 - 0.22 * uSeverity, big);
  float speckle = smoothstep(0.55, 0.75, fine) * 0.8;
  float soot = clamp(max(patches, speckle) * uSeverity * 1.1, 0.0, 0.95);
  vec3 tar = vec3(0.045, 0.040, 0.038);
  c = mix(c, tar, soot);
  // keep a hint of the original veins so it still reads as tissue
  diffuseColor.rgb = mix(c, c * (0.6 + 0.4 * lum * 2.0), 0.25 * uSeverity);
}`,
      );
  };
  m.customProgramCacheKey = () => `lung-damage-${severity}`;
  m.roughness = Math.min(1, (m.roughness ?? 1) + 0.15 * severity);
  return m;
}

function Lungs({ x, severity }: { x: number; severity: number }) {
  const { scene } = useGLTF(MODEL_URL);
  const group = useRef<THREE.Group>(null);
  const object = useMemo(() => {
    const copy = scene.clone(true);
    copy.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh)
        mesh.material =
          severity > 0
            ? darken(mesh.material as THREE.MeshStandardMaterial, severity)
            : mesh.material;
    });
    // centre and scale to a 2-unit tall model
    const box = new THREE.Box3().setFromObject(copy);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const s = 2 / Math.max(size.y, 1e-6);
    copy.position.sub(centre.multiplyScalar(s));
    copy.scale.setScalar(s);
    const holder = new THREE.Group();
    holder.add(copy);
    return holder;
  }, [scene, severity]);

  useFrame((_, dt) => {
    if (group.current) group.current.rotation.y += dt * 0.25;
  });

  return (
    <group ref={group} position={[x, 0, 0]}>
      <primitive object={object} />
    </group>
  );
}

export default function LungsViewer3D({
  severity = 0.88,
  paused = false,
}: {
  severity?: number;
  paused?: boolean;
}) {
  return (
    <Canvas
      frameloop={paused ? "never" : "always"}
      dpr={[1, 2]}
      camera={{ fov: 30, position: [0, 0.05, 5.3] }}
      gl={{ antialias: true, alpha: true }}
    >
      <ambientLight intensity={0.55} />
      <hemisphereLight args={["#fff4ee", "#2a1a18", 0.7]} />
      <directionalLight position={[3, 4, 5]} intensity={1.6} />
      <directionalLight
        position={[-4, 1, -3]}
        intensity={0.6}
        color="#ffd9cc"
      />
      <Suspense fallback={null}>
        <Lungs x={-1.25} severity={0} />
        <Lungs x={1.25} severity={severity} />
      </Suspense>
    </Canvas>
  );
}

useGLTF.preload(MODEL_URL);

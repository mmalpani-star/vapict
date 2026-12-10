/** Hardware LED colour: emerald > 50%, amber 20–50%, crimson < 20%. */
export function ledHex(pct: number): string {
  return pct > 50 ? "#18e08f" : pct >= 20 ? "#ffb020" : "#ff2a3d";
}

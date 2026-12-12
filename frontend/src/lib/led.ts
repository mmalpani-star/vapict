/** Device LED colour by how much of the vape is left: emerald > 50%, amber 20–50%, crimson < 20%. */
export function ledHex(remainingPct: number): string {
  if (remainingPct > 50) return "#18e08f";
  if (remainingPct >= 20) return "#ffb020";
  return "#ff2a3d";
}


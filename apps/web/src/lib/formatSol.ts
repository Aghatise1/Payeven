const LAMPORTS_PER_SOL = 1_000_000_000;

export function formatSol(lamports: number): string {
  return (lamports / LAMPORTS_PER_SOL).toFixed(9).replace(/0+$/, "").replace(/\.$/, "");
}

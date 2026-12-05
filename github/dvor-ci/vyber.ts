// Which machine takes the next CI job: the least loaded one that has room, in the order of STROJE on a tie.

export type Stav = {
  stroj: string;
  vlakna: number; // nproc
  load: number; // 1-minute load average
  volneMB: number; // MemAvailable
  joby: number; // dvor-ci jobs running there now
  max: number; // most jobs at once on that machine
  pripraveny: boolean; // answered and has the runner from dvor-runner.sh
};

// A CI job (bun install, a browser for tests) needs about this much; below it the machine would swap or earlyoom.
export const MIN_MB = 1500;

const volny = (s: Stav) => s.pripraveny && s.joby < s.max && s.volneMB >= MIN_MB && s.load < s.vlakna;
const zataz = (s: Stav) => (s.load + s.joby) / s.vlakna;

export const vyber = (stavy: Stav[]) =>
  stavy
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => volny(s))
    .sort((a, b) => zataz(a.s) - zataz(b.s) || a.i - b.i)[0]?.s.stroj;

// Why a machine is not taking jobs, for `dvor-ci stav`.
export const preco = (s: Stav) =>
  !s.pripraveny ? "neodpovedá alebo nemá runner (dvor-runner.sh)"
  : s.joby >= s.max ? `už má ${s.joby}/${s.max} úloh`
  : s.volneMB < MIN_MB ? `málo pamäte (${s.volneMB} MB < ${MIN_MB})`
  : s.load >= s.vlakna ? `preťažený (load ${s.load} ≥ ${s.vlakna} vlákien)`
  : "voľný";

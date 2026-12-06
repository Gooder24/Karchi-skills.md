// Which machine takes the next CI job: the least loaded one that has room, in the order of STROJE on a tie. A job pinned
// to one machine (runs-on: dvor-asus, for what only asus can build) goes only there.

export type Stav = {
  stroj: string;
  vlakna: number; // nproc
  load: number; // 1-minute load average
  volneMB: number; // MemAvailable
  joby: number; // dvor-ci jobs running there now
  max: number; // most jobs at once on that machine
  pripraveny: boolean; // answered and has the runner from dvor-runner.sh
  pauza?: boolean; // its launcher failed a moment ago, so it rests (dvor-ci)
};

// A CI job (bun install, a browser for tests) needs about this much; below it the machine would swap or earlyoom.
export const MIN_MB = 1500;

const miesto = (s: Stav) => s.pripraveny && !s.pauza && s.joby < s.max && s.volneMB >= MIN_MB;
const volny = (s: Stav) => miesto(s) && s.load < s.vlakna;
const zataz = (s: Stav) => (s.load + s.joby) / s.vlakna;

// A pinned job has nowhere else to go, so it waits only for a free slot there, not for the load to drop (as it did on
// a runner of its own before).
export const vyber = (stavy: Stav[], pin?: string) =>
  pin ? stavy.find((s) => s.stroj === pin && miesto(s))?.stroj
  : stavy
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => volny(s))
    .sort((a, b) => zataz(a.s) - zataz(b.s) || a.i - b.i)[0]?.s.stroj;

// Why a machine is not taking jobs, for `dvor-ci stav`.
export const preco = (s: Stav) =>
  s.pauza ? "runner sa tam nespustil, 5 min bez úloh"
  : !s.pripraveny ? "neodpovedá alebo nemá runner (dvor-runner.sh)"
  : s.joby >= s.max ? `už má ${s.joby}/${s.max} úloh`
  : s.volneMB < MIN_MB ? `málo pamäte (${s.volneMB} MB < ${MIN_MB})`
  : s.load >= s.vlakna ? `preťažený (load ${s.load} ≥ ${s.vlakna} vlákien)`
  : "voľný";

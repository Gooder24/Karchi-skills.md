import { expect, test } from "bun:test";
import { type Stav, vyber } from "./vyber";

const s = (stroj: string, o: Partial<Stav> = {}): Stav =>
  ({ stroj, vlakna: 4, load: 0.5, volneMB: 2500, joby: 0, max: 1, pripraveny: true, ...o });

test("the overloaded asus of 5 Dec (load 25 on 12) loses to an idle e540", () => {
  expect(vyber([s("asus", { vlakna: 12, load: 25, volneMB: 1600, max: 2 }), s("e540", { load: 0.1 })])).toBe("e540");
});

test("least load per thread wins; a tie goes to the first machine", () => {
  expect(vyber([s("e540", { load: 2 }), s("dell", { load: 1 }), s("asus", { vlakna: 12, load: 6, max: 2 })])).toBe("dell");
  expect(vyber([s("e540"), s("dell")])).toBe("e540");
});

test("a running job counts, so two queued jobs land on two machines", () => {
  expect(vyber([s("e540", { joby: 1, max: 2 }), s("dell")])).toBe("dell");
});

test("no machine with room: the job waits in GitHub's queue", () => {
  expect(vyber([s("e540", { volneMB: 900 }), s("dell", { joby: 1 }), s("asus", { pripraveny: false })])).toBeUndefined();
});

test("a job pinned to asus goes there even when it is busy, and never elsewhere", () => {
  const asus = s("asus", { vlakna: 12, load: 25, max: 2 });
  expect(vyber([s("e540"), asus], "asus")).toBe("asus");
  expect(vyber([s("e540"), { ...asus, joby: 2 }], "asus")).toBeUndefined();
  expect(vyber([s("e540"), { ...asus, pripraveny: false }], "asus")).toBeUndefined();
});

test("a machine resting after a failed launch takes no job, pinned or not, until the rest ends", () => {
  expect(vyber([s("e540", { load: 0.1, pauza: true }), s("dell")])).toBe("dell");
  expect(vyber([s("asus", { pauza: true })], "asus")).toBeUndefined();
  expect(vyber([s("asus", { pauza: false })], "asus")).toBe("asus");
});

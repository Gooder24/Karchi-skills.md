#!/usr/bin/env bun
// cliproxy-tunel: forwards OAuth callback ports (54545 Claude, 1455 Codex) from this machine
// to asus so OAuth logins in http://<asus>:8317/management.html (asus's Tailscale address) complete automatically
// without pasting localhost callback URLs. On exit, runs cliproxy-nastav locally.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join } from "node:path";

// The Tailscale address of a machine by its Tailscale name; addresses are not written in this public repo.
const tailnetIp = (name: string) =>
  spawnSync("tailscale", ["ip", "-4", name], { encoding: "utf8", timeout: 10_000 }).stdout?.trim().split("\n")[0] || name;
const PANEL = `http://${tailnetIp("asus-vivobook-x1504v")}:8317/management.html`;

if (hostname() === "asus-vivobook-x1504v") {
  console.log(`Si priamo na asuse – tunel netreba. Otvor ${PANEL}`);
  process.exit(0);
}

console.log("Otváram OAuth tunel na asus (localhost:54545 Claude, localhost:1455 Codex)...");
console.log(`Otvor v prehliadači: ${PANEL}`);
console.log("Po prihlásení účtov stlač Ctrl+C (nastavenia sa hneď obnovia).");

const proc = Bun.spawn(
  [
    "ssh",
    "-N",
    "-o",
    "ExitOnForwardFailure=yes",
    "-L",
    "127.0.0.1:54545:127.0.0.1:54545",
    "-L",
    "127.0.0.1:1455:127.0.0.1:1455",
    "asus",
  ],
  { stdin: "inherit", stdout: "inherit", stderr: "inherit" },
);

const stop = () => proc.kill("SIGTERM");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
await proc.exited;

const nastav = join(homedir(), ".local/bin/cliproxy-nastav");
if (existsSync(nastav)) {
  const r = Bun.spawn(["bun", nastav], { stdout: "inherit", stderr: "inherit" });
  await r.exited;
}

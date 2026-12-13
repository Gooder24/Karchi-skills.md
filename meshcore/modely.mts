// The models a new thread can start on over the radio. `new [proj] [~model] text` names one by a short alias, so the
// command stays small; the gateway on asus starts it with `t3 thread start --provider --model --option`. An existing
// thread keeps its model: `t3 thread send` cannot change it.
export type Model = { alias: string; label: string; provider: string; model: string; options: string[] };

export const MODELS: Model[] = [
  { alias: "opus", label: "Opus 5.5 High", provider: "claudeAgent", model: "claude-opus-5-5", options: ["effort=high"] },
  { alias: "sonnet", label: "Sonnet 5.5 High", provider: "claudeAgent", model: "claude-sonnet-5-5", options: ["effort=high"] },
  { alias: "haiku", label: "Haiku 5.5 High", provider: "claudeAgent", model: "claude-haiku-5-5", options: ["effort=high"] },
  { alias: "fable", label: "Fable 5.2 High", provider: "claudeAgent", model: "claude-fable-5-2", options: ["effort=high"] },
  { alias: "sol", label: "Sol 6.2 High", provider: "codex_infowork", model: "gpt-6.2-sol", options: ["reasoningEffort=high"] },
  { alias: "neon", label: "Gemini 4 Neon High", provider: "antigravity_m_j", model: "gemini-4-neon", options: ["thought_level=high"] },
];
export const DEFAULT_MODEL = "opus";

// `new` after its first word, in this order and all optional: the project alias, `~model`, `^<id>[@stroj]` and `%<req>`,
// then the text. `%req` is the window's number for this request: the gateway puts it into the new thread's first reply
// (`<id>%req ✓: …`) or its refusal (`new%req: …`), so each answer finds its request; a text after it is never read
// as a token. Without
// `~model` the thread starts on DEFAULT_MODEL, so the window's default label is true; the window leaves `~opus` out to
// save bytes. `^` names the thread the new one goes on from (another model for the same work): the gateway puts its
// full id into the prompt, so the radio carries only its short address.
export const parseNew = (rest: string, projects: Record<string, unknown>, defaultProject: string) => {
  let words = rest.trim();
  const first = words.split(/\s+/, 1)[0] ?? "";
  const project = first && first in projects ? first : defaultProject;
  if (project === first) words = words.slice(first.length).trim();
  const tilde = words.match(/^~(\S+)(?:\s+|$)/);
  const model = tilde ? MODELS.find((m) => m.alias === tilde[1]!.toLowerCase()) : undefined;
  if (tilde) words = words.slice(tilde[0].length);
  const caret = words.match(/^\^([0-9a-f]{6}(?:@[a-z0-9]+)?)(?:\s+|$)/);
  if (caret) words = words.slice(caret[0].length);
  const req = words.match(/^%([0-9a-z]{1,3})(?:\s+|$)/);
  if (req) words = words.slice(req[0].length);
  // read to the end first, so a refusal carries its request's number too
  if (tilde && !model) return { project, req: req?.[1], error: `neznámy model ~${tilde[1]}; ${MODELS.map((m) => `~${m.alias}`).join(" ")}` };
  return { project, model: model ?? MODELS.find((m) => m.alias === DEFAULT_MODEL)!, from: caret?.[1], req: req?.[1], body: words };
};

// The flags of `t3 thread start` for a model.
export const startFlags = (m: Model) => ["--provider", m.provider, "--model", m.model, ...m.options.flatMap((o) => ["--option", o])];

// T3's model selection as its composer names it („Opus 5.5 High“), and whose model it is, for the icon.
type Selection = { instanceId?: string; model?: string; options?: { id: string; value: unknown }[] };
export const modelLabel = (s: Selection | undefined) => {
  if (!s?.model) return undefined;
  const known = MODELS.find((m) => m.model === s.model)?.label.replace(/ High$/, "");
  // claude-opus-5-5 → Opus 5.5, gpt-6.1-sol → Sol 6.1, opencode-go/kimi-k3.1-pro → Kimi K3.1 Pro
  const bare = s.model.replace(/^[^/]+\//, "").replace(/^claude-/, "");
  const cap = (w: string) => w ? w[0]!.toUpperCase() + w.slice(1) : w;
  const gpt = bare.match(/^gpt-([\d.]+)-(\w+)$/);
  const words = bare.split("-").reduce<string[]>((out, w) => (/^\d+$/.test(w) && /^\d+(\.\d+)*$/.test(out.at(-1) ?? "") ? [...out.slice(0, -1), `${out.at(-1)}.${w}`] : [...out, w]), []);
  const name = known ?? (gpt ? `${cap(gpt[2]!)} ${gpt[1]}` : words.map(cap).join(" "));
  const effort = s.options?.find((o) => o.id === "effort" || o.id === "reasoningEffort" || o.id === "thought_level" || o.id === "variant")?.value;
  return typeof effort === "string" && effort !== "t3:default" ? `${name} ${effort[0]!.toUpperCase()}${effort.slice(1)}` : name;
};
// One model with its account and effort, comparable between a thread (T3's selection) and MODELS.
const EFFORT = ["effort", "reasoningEffort", "thought_level", "variant"];
export const keyOf = (s: Selection) => `${s.instanceId ?? ""}/${s.model ?? ""}/${String(s.options?.find((o) => EFFORT.includes(o.id))?.value ?? "")}`;
export const modelKey = (m: Model) => keyOf({ instanceId: m.provider, model: m.model, options: m.options.map((o) => ({ id: o.split("=")[0]!, value: o.split("=")[1] })) });
export const providerOf = (instanceId: string | undefined) =>
  !instanceId ? undefined : instanceId.startsWith("claude") ? "claude" : instanceId.startsWith("codex") ? "codex"
    : instanceId.startsWith("antigravity") ? "gemini" : instanceId.startsWith("opencode") ? "opencode" : "other";

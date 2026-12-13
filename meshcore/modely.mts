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

// `new` after its first word: the project alias, then `~model`, both optional, then the text.
export const parseNew = (rest: string, projects: Record<string, unknown>, defaultProject: string) => {
  let words = rest.trim();
  const first = words.split(/\s+/, 1)[0] ?? "";
  const project = first && first in projects ? first : defaultProject;
  if (project === first) words = words.slice(first.length).trim();
  const tilde = words.match(/^~(\S+)\s*/);
  const model = tilde ? MODELS.find((m) => m.alias === tilde[1]!.toLowerCase()) : undefined;
  if (tilde && !model) return { project, error: `neznámy model ~${tilde[1]}; ${MODELS.map((m) => `~${m.alias}`).join(" ")}` };
  return { project, model, body: tilde ? words.slice(tilde[0].length) : words };
};

// The flags of `t3 thread start` for a model.
export const startFlags = (m: Model) => ["--provider", m.provider, "--model", m.model, ...m.options.flatMap((o) => ["--option", o])];

// T3's model selection as its composer names it („Opus 5.5 High“), and whose model it is, for the icon.
type Selection = { instanceId?: string; model?: string; options?: { id: string; value: unknown }[] };
export const modelLabel = (s: Selection | undefined) => {
  if (!s?.model) return undefined;
  const known = MODELS.find((m) => m.model === s.model)?.label.replace(/ High$/, "");
  const bare = s.model.replace(/^claude-|^opencode\//, "");
  const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
  const gpt = bare.match(/^gpt-([\d.]+)-(\w+)$/), versioned = bare.match(/^([a-z]+)-(\d+)-(\d+)$/);
  const name = known ?? (gpt ? `${cap(gpt[2]!)} ${gpt[1]}` : versioned ? `${cap(versioned[1]!)} ${versioned[2]}.${versioned[3]}` : cap(bare));
  const effort = s.options?.find((o) => o.id === "effort" || o.id === "reasoningEffort" || o.id === "thought_level" || o.id === "variant")?.value;
  return typeof effort === "string" && effort !== "t3:default" ? `${name} ${effort[0]!.toUpperCase()}${effort.slice(1)}` : name;
};
export const providerOf = (instanceId: string | undefined) =>
  !instanceId ? undefined : instanceId.startsWith("claude") ? "claude" : instanceId.startsWith("codex") ? "codex"
    : instanceId.startsWith("antigravity") ? "gemini" : instanceId.startsWith("opencode") ? "opencode" : "other";

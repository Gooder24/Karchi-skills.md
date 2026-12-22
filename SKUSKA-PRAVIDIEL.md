# Skúška krátkych pravidiel (Karchi, 2026-12-22)

Opus 5.6, Astra 6.3 a Neon idú na skúšku s krátkym `AGENTS.md`. Keď ho Karchi chce späť:
`git revert --no-edit $(git log --format=%h e6120dd^..HEAD -- AGENTS.md)` vráti staré pravidlá aj kontroly v hooku.
Samotný `git revert e6120dd` už skončí konfliktom, lebo `AGENTS.md` sa odvtedy menil. gstack je len na x270 a je skrytý, nie zmazaný: v Claude ho Karchi spustí cez `/meno`,
modelom sa vráti zmazaním jeho riadkov `user-invocable-only` zo `skillOverrides` v `~/.claude/settings.json`, v Codexe
presunom `~/.local/share/gstack-codex-skills/*` do `~/.codex/skills/`.

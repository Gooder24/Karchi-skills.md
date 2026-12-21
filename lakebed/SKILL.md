---
name: lakebed
description: Put a small page or app online in seconds on a public *.lakebed.app address, free, with shared data, files and guest or Google sign-in, with the `lakebed` command on every machine. Use when Karchi only needs to show or try something quickly outside this thread - „rýchlo ukáž“, „pošli mi link“, „nech to otvorím na mobile“, a one-off poll, vote, sign-up list or form for a few people - and suggest it when he asks where to host such a throwaway thing. Not for a demo he looks at in the thread (skill ukazka), anything that should last (hp, dvoriste.xyz), or eSYST, customer or private data.
---

# Lakebed: a throwaway app with an address

Karchi, 2026-12-17: „daj to do návrhov agentovi ak potrebujem iba niečo zobraziť rýchlo“. Lakebed hosts the app, so it
opens on any network and none of his machines has to run.

## When

| What he needs | Where |
|---|---|
| Look at a design or try a flow here in the thread | skill `ukazka` (`html_render`), nothing is published |
| Open it on a phone, send the link to someone, several people write into it, for days | Lakebed |
| It should last, needs its own domain, npm packages, a schedule, or more than 1 MiB of data | `hp` (`~/.work/karchi-skills/stroje.md`, Hosting) |

The address is public: anyone who has it can open the app. Only made-up data, or data that the people who get the link
may all see. Nothing from eSYST, no customers, no passwords, no chats. Lakebed is an alpha without backups, so nothing
whose loss would matter.

## How

```sh
mkdir -p ~/projects/<name> && cd ~/projects/<name>   # the folder name becomes the app name
lakebed init        # a working starter (todo list); read its AGENTS.md, the API is there
lakebed deploy      # about 10 s; prints the address; run again after every edit, the address stays
lakebed logs <id>   # also: inspect <id>, db dump <id>, build
```

1. `server/index.ts` holds the tables, queries and mutations, `client/index.tsx` exports `App` (Preact, Tailwind
   classes). Delete what the app does not use from the starter. No npm packages, CSS files or Node modules.
2. Give `<main>` `style={{ fontFamily: "system-ui, sans-serif" }}`: Lakebed's default font list draws wide gaps between
   words on e540, which has no Noto Sans.
3. `pozri web <address>` and `pozri web --mobil <address>`, then use it once yourself (skill `overenie`). There is no
   local preview: `lakebed dev` cannot be reached inside the VM.
4. Give him the address. It does not expire: when he no longer needs the app, `lakebed deploy terminate <id> --yes`
   takes it down for good (`lakebed deploy list` shows all of them), but Lakebed keeps its data, another reason for
   nothing private there.

Limits per app: 10 000 requests and 1 000 writes a day, 16 384 rows, 1 MiB of data, 1 MiB of code; files 5 MiB each.
Docs for agents: https://docs.lakebed.dev/llms.txt (an index, fetch one page).

## Where it runs

The CLI is foreign code (npm `lakebed`, MIT), so `lakebed` runs it in `sandbox` on asus (e540 and x270 have
virtualization off in the BIOS), where it sees only a fresh copy of the app's folder and the token. asus must be up.
`lakebed.json` in the app's folder says which app it is: keep it, or the next `deploy` makes a new app at a new address.

The apps belong to the account Gooder24 (signed in with GitHub, `read:user`; Lakebed has no sign-in by e-mail). Its
personal token `karchi-agenti` is in `~/.config/lakebed/token` on asus (mode 600); never print it. When it is missing or
revoked, an app is anonymous and expires after 7 days. A new one: `POST https://api.lakebed.dev/v1/auth/cli-sessions`,
approve `verificationUrl` with `helium` after comparing the code, exchange the session for a token, then
`POST /v1/me/tokens` with `{"deployId":null,"name":"karchi-agenti"}` and save its `rawToken`.

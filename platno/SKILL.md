---
name: platno
description: The eSYST design canvas in Paper (paper.design), file „eSYST – plátno“, where Karchi sees the SPOTREX redesign and today's look and measured design elements of the other eSYST systems (ENEX, QUANTIO, ProLex, TENDERnet, eVISIO, TRAFFEX) and of esyst.sk, and comments on them, instead of demos sent into the thread. Use before designing, restyling or showing any screen, page or design-language change of an eSYST system or of esyst.sk, when asked how a system looks or which fonts and colours it uses, when he says plátno, canvas, Paper, „daj to do Paperu“, „pozri môj komentár“, or refers to something he selected or commented on there.
---

# eSYST plátno in Paper

Karchi, 2026-12-15: „paper chcem využiť na to, aby si mi ty tie ukážky nemusel ukazovať a posielať, ale aby sme to
videli v canvase a ja ti do toho budem môcť hovoriť“. One shared file holds the eSYST design language and every
eSYST system and website; designs go there, he looks and comments there.

Karchi, same day: „ostatné systémy som nechcel meniť, chcel som tam dať iba current state a vieme ktoré dizajn
prvky používa“. Only **SPOTREX** is being redesigned. ENEX, QUANTIO, ProLex, TENDERnet, eVISIO, TRAFFEX and
esyst.sk are in the canvas **as they look today**: a screenshot of their public site and the design elements
measured from it (font, type sizes, colours, buttons, radii). Never draw a redesign of them unless he asks for
one by name.

Karchi, same day: „prečo je toto spolu a tie ostatné sú oddelene … neprečítal si celú stránku, dal si iba úvodný
frame“. **Every system has its own page**, never several on one, and the screenshot is **the whole page from top to
bottom**, with content that only appears on scrolling; the design elements are measured from the whole page and
the sheet also lists the page's parts from the top.

## The file

- **eSYST – plátno**: https://app.paper.design/file/01M9W719RYY45K5ZNVAZDX757S (fileId `01M9W719RYY45K5ZNVAZDX757S`),
  team „eSYST“, Free plan.
- Pages, in this order: **Dizajnový jazyk** (the language of the SPOTREX redesign: brand, SPOTREX colour, text,
  states, type, density), then **SPOTREX** (the redesign), **ENEX**, **QUANTIO**, **ProLex**, **TENDERnet**,
  **eVISIO**, **TRAFFEX** (today's state, one page each), then **esyst.sk** (today's state).
- **Refreshing today's state:** `bun dnes.ts <dir> [key,key]` (this folder) scrolls each site to the bottom,
  opens boxes that scroll on their own (ENEX and ProLex keep their content in one), screenshots the whole page at
  1440 px (2/3 scale) and writes everything it measured on the whole page to `<dir>/prvky.json`: every text style,
  heading, kind of button, form field, card, radius, border, shadow, gradient and the page's sections. Look at the
  screenshot, copy changed values into the data in `gen-dnes.ts`, then
  `bun gen-dnes.ts <dir> <key> <out.json> <targetNodeId> replace` and `bun paper.ts write_jsx @<out.json>`.
  `paper.ts` reads the Paper login of Claude Code from `~/.claude/.credentials.json` at run time, refreshes it when
  it has run out (it lives 5 minutes) and writes the new one back there; never print it. Write the date of the
  screenshot on the sheet.
- **Behind the login: demo only** (Karchi, 2026-12-15: „nájdi demo“). Screens of a system after login come only from
  a demo account or demo firm, never a real client's data, because Paper keeps the file in its own cloud. Ask for
  the login with `request_secret` (delivery file), read it only inside the command, and keep the browser session
  in the scratchpad and delete it after. `prihlaseny.ts` shoots and measures the signed-in pages; it covers with solid grey (a blur let names be guessed) posts by
  real users, the bottom bar with the signed-in name, and with `DEMO_PLACE` table rows outside the demo's place. In `gen-dnes.ts` the site gets an `app` part with the
  screens, drawn under the public page on the same sheet. ENEX: Karchi's login is the demo firm
  „DEMO – Skúšobný prístup“ (made-up places in Vyšná Testovňa).
- **Checking a sheet without Paper** (the week's limit is used up): `bun nahlad.ts <out.json> <png>` draws the same
  JSX in Chromium. It is close to Paper, but fonts Paper has and the machine lacks (Open Sans, Ubuntu) fall back.
- The tokens in the file are the design language: `--color-*`, `--font-*`, `--text-*`, `--radius-*`,
  `--spacing-*`. Their source is `systemy/tokens.css` in `e-SYST/dizajn` (`~/projects/esyst-dizajn`); a change of
  the language is made in both. `--color-product` points at `--color-spotrex`. The tokens `--color-enex*` and
  `--color-quantio*` left in the file belong to a dropped redesign: do not use them.

## Working in it

- Claude Code has the `paper` MCP server (user scope, signed in on asus; on another machine:
  `claude mcp add --transport http -s user paper https://mcp.paper.design`, then `claude mcp login paper`).
  Read its guide once per session (`get_guide`, topic `paper-mcp-instructions`).
- **His feedback:** start every turn about the canvas with `list_comment_threads` (open threads) and
  `get_selection` (what he has selected when he says „toto“, „tu“). Answer by changing the design; when a thread
  is fully handled, `set_comment_thread_status` resolved. Say in the reply which artboards changed.
- **Change, do not redraw:** `update_styles`, `set_text_content`, `move_nodes` before new JSX; he cannot undo
  your changes. A big screen is generated by a small TypeScript script into one JSX string (style objects inline,
  every `<p>` with `fontFamily: 'var(--font-sans)'` and `color: 'var(--color-ink)'`, CSS variables only as one
  whole string, no margin, grid or tables) and written in one `write_jsx` call.
- Look at every artboard you touched (`get_screenshot`) before you answer, call `finish_working_on_nodes`, and
  give him the link to the page, not pasted images. A clickable HTML ukážka (skill `ukazka`) is still made when
  behaviour has to be tried (keys, steps, phone menu); put its screenshots in Paper only if he asks.
- Made-up data only, as in every demo (Ukážková, Vzorová, Obec Vzorová); facts about the company from skill
  `o-firme`.

## Limit

The Free plan allows **100 MCP tool calls a week** for the whole team (Pro: about 16–20 USD per editor a month,
1 000 000 calls). One new screen costs about 4 calls (artboard, JSX, screenshot, finish), a round of his comments
about 3–6. Count your calls; when the week's budget is near its end, tell him before you start, and never spend
calls on screenshots you will not look at.

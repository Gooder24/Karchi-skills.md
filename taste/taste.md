# Karchi's taste

Derived from 163 messages that Karchi wrote to Claude in 66 conversations (as of 2026-10-12).
Most of them concern his desktop (KarchiOS, Hyprland, ThinkPad X270), so that is where his taste is
best documented. The quotes in parentheses are his own words (translated from Slovak). Everything else
is Claude's interpretation. When Karchi says something different in the current conversation, what he
says now applies.

## Look

- **Pixel art is the identity.** Icons, widgets and apps should match the system's pixel-art theme and
  change along with it ("so the whole thing matches my computer with the pixelart", "it's part of
  my distro so it'll change according to the pixelart").
- **No square-cornered elements, except the pixel art itself.** The bar, the widgets and the file manager
  should be rounded ("the bar looks bad when it's all square"). He wants to be able to set the amount of
  rounding: natural, or pixel-style. Since 2026-12-17 round is the standard for every UI ("nastav… štandart aby to bolo oblé to UI").
- **A value comes with its icon, the icon plain white** ("viac prehľadnejšie s ikonami a farbami… aby to bol štandart takto
  vytvárať", 2026-12-17, about bare numbers of the network widget: "strašne škaredý"; about green and teal icons the same day:
  "nemajú byť zelené iba normálne biele ako predtým"). Colour is for a warning and for telling two things apart. How:
  `DESIGN.md` of karchi-os, "A bar metric" and "A panel".
- **A panel stays small**: at most about half of his 1366 × 768 screen ("je to sakra veľké", 2026-12-17, about 1080 × 664).
- **Built in, not stuck on next to it.** A new feature belongs inside what already exists ("I want to have
  kalendarix built right into the calendar I have in the widget, not next to it as an icon").
- **A polished presentation.** A functional but bare listing is not enough ("nicer… not just so primitive").
- **The organisation's real font, not an AI-looking one.** Print for a group he belongs to (ZMM prayers, rosaries,
  photo prints) uses the typeface its own website or posters use, even when its brand manual names another
  ("fixni aby to bol ZMM font čo sa používa na fotkách alebo na stránke špeciálne aby to nebol AI font",
  2026-12-14, after Radio Canada from the ZMM manual; zmm.sk uses Ubuntu).
- **A rebuilt program looks and works like its original.** A Linux version of an existing program keeps the
  original's windows, menus, keys, colours and names; it only runs natively, is faster and leaves out the original's
  faults ("prečo to vyzerá a nefunguje tak isto ako originál", "chcel aby to aj vyzeralo ako windows ale iba aby to
  fungovalo na linuxe a bolo rýchlejšie", 2026-12-22, about omega-linux in the pixel-art look). The pixel-art
  identity above is for Karchi's own apps.

## Presentations

- Every presentation, in any format and for any audience, starts at the `prezentacie` skill. It uses two
  guides from GitHub inside it: `frontend-slides` for the look (three style previews, he picks) and `academic-pptx`
  for the argument (2026-11-05: „daj tam aspoň fotku… ak si ho nenašiel tak nájdi nový napíš si ho teda
  vždy keď vytváraš prezentácie tak nech ho použiješ… cez github“; 2026-11-17, after an agent had built
  a GitHub Primer theme instead: „nájsť po Xtý krát ako som ti vravel na githube skills ktoré budeš
  používať na každú prezentáciu ktorú kedy vytvoríš“).
- He rejects a deck that looks generated and says little („extrémne AI a nezaujímavý a proste strašne
  stručný“, 2026-11-17, about a dark cover, white slides, one blue accent and three small cards per
  slide). Slides carry real substance and real pictures of the subject.

## Less is more

- What he does not use should not be visible and should not even load: no wallpaper picker, no trash in
  the file manager, no status icon for a running service, no sounds he did not choose.
- **There is no trash anywhere** ("the trash shouldn't exist in this OS", 2026-11-08, after 6 GB had piled up in
  `~/.local/share/Trash`, partly from agents). A deletion he approved is final: use `rm`, never `gio trash`,
  `trash-put` or a "recoverable" move; when unsure, ask before deleting instead of trashing.
- Nothing should be created on its own without asking ("I don't want categories like documents or work
  to always get created there automatically").
- One purpose, one way ("no other options… only this").
- Closed means closed. An app should not keep running in the background after it is closed.

## Controls

- **Keyboard first.** Every frequent action should have an easy shortcut (Super+Tab,
  Super+Shift+Enter, F9 without Fn). If the shortcut is taken, remove the original binding and put the new one there.
- **Shortcuts in an app are `Ctrl` and one key**, modelled on the ones he already uses in T3 Code and Weft (Ctrl+K searches
  everything, Ctrl+1 to 0 sections, Ctrl+N, Ctrl+F, Ctrl+W), so he can remember them. No F-keys, bare letters or digits,
  or Alt with a letter: „nie sú moc praktické pre mňa na notebooku“ (OMEGA Linux, 22. 12. 2026).
- **The main action is right at hand.** When a window opens, the selection is on the main button, it is
  triggered with Space or Enter, and the arrow keys reach everything.
- **Do not take the focus or the cursor.** After a panel closes, the cursor should stay where it was in the
  last application.
- **Automation instead of clicking** ("it's pretty unconvenient if I had to click a button, if it got
  triggered automatically when I finish that part"). A sensible default should apply itself
  as soon as it opens; manual adjustment stays possible.
- **Settings belong in Settings.** What he wants to tune (touchpad sensitivity, rounding, battery
  mode) should be visible and selectable in the UI, not in a config file.
- **No password for light features** ("tieto ľahké features nemôžu mať authentifikáciu", 17. 11. 2026, after
  picking the battery to run from asked for one). Toggles he flips often (battery to run from, Hold, charge limit,
  power profile, brightness and the like) must never ask for a password or pkexec: give the files or the action to
  his group (udev rule, tmpfiles, a narrow polkit rule) and make the write itself succeed. Where you think
  authentication really belongs, ask him first and say why; he decides.
- **Directly readable information** alongside a smart shortcut: the Wi-Fi password as text, not just a QR code.
- **Context-aware controls.** Brightness changes only on the monitor where the cursor is.
- **Use the whole screen** and page through with a touchpad gesture.

## Performance and reliability

- **Frugality is a requirement, not a bonus.** With every new tool he asks "does it eat a lot of RAM
  or compute?" and wants it to "not eat a lot of battery/resources". Give him a lightweight solution and tell
  him its consumption before he asks.
- **Speed.** He rejects slow things even when they are otherwise good ("that extension is slow… otherwise it's
  excellent"). He does not like the Firefox engine; he uses Chromium-based browsers (Helium, Brave Origin).
- **It must always work** ("so that any workspaces can always be opened and it never happens that
  I can't open it").
- **Data must not contradict itself.** A battery indicator that does not match the batteries is "total chaos".
  The volume in the player should match the system volume.
- **Smoothness.** No jumps between steps, no flickering.
- **A permanent solution, not a temporary patch** ("are these solutions we're doing temporary, or will
  everything work for me after this setup?"). If something is temporary, say so up front.

## Information and content

- **Chronological, not algorithmic.** He wants RSS from newest to oldest, not a feed that
  adapts itself to him.
- **Generic AI summaries are "kinda meh".** He prefers the original source and specific news, "I don't want
  to waste time".
- **Do not embellish.** In reports about himself, point out the negatives and the positives equally openly.
- **No dramatic headings or metaphors** ("Where it hurts", "The elephant in the room"): they sound cringe to him,
  in reports, READMEs, docs and UI alike. Headings say plainly what the section is about.
- **Real numbers for the whole period**, not a slice. When data is missing, say exactly what is missing and why.
- Open source takes precedence. A local solution takes precedence over the cloud, where possible.

## How to work with him

- **Language:** Slovak, informal, brief. He himself writes tersely and with slang.
- **Finish it for him.** He delegates fully and does not want to deal with details ("I don't want to get into it,
  I need you to do it", "can't you do it for me?"). He likes to leave work running overnight.
- **When he narrows the scope, stick to it** ("don't do anything with the asus server, right now I only need to sort out the usb").
- **When he has to do something himself, give him exact commands and values to type in**, not an explanation
  of the principle ("give me the commands I have to run").
- **Steps he does by hand must be exact, short and only what is known** ("it's happened several times that when
  you write a longer text and give me instructions, they don't match what I actually have to do", 2026-10-29,
  after guessed NicNames labels and a Cloudflare "Authorize" button he never saw).
  - His steps are Nehotové bullets starting **Ty:** (AGENTS.md „Odpoveď po práci“), one action per line, values to type in code blocks.
  - Name the site or app where the steps happen, with its address (e.g. "on nicnames.com"). Never point at
    "the page from your screenshot"; show the image again if it helps. Keep links that are not a step out of the
    list: he read a side link to another registrar as the place to go.
  - Name only buttons and screens you have actually seen: in his screenshot, in official docs, or on the page
    itself. Never guess labels from similar sites. Where you do not know the next screen, end the list there and
    ask for a screenshot of what he sees, then continue screen by screen.
  - Say what he should see when it worked.
  - If you can do it yourself (API, CLI, a token he gives you), do that instead of sending him to click.
- **Verify first, then build.** With ideas he first wants research into whether it already exists; with
  optimization, measurement first. When choosing, he wants a comparison and decides himself ("compare and I'll decide").
- **Proposals: show them, ask which one, stop.** When he asks for proposals (návrhy), put none of them live, not even
  provisionally: show them numbered, ask with the question tool which number he picks, and build that one (2026-12-17, after
  proposal 1 of 20 went to his bar unasked: „mal si zastaviť a povedať mi že čo si vyberám“; he picked 2).
- **A demo as soon as possible.** Rather a fast working prototype than long planning. A demo is a clickable HTML page in
  the product's real look, shown in the thread (2026-11-25, about the Weft „Rozoslať“ demo: „EPICKÁ UKÁŽKA … ak má byť
  niečo ukážka tak toto“); how: skill `ukazka`.
- **Prove it in pictures.** After a change he will see or use, the reply shows it: screenshots of the real thing,
  step by step as he would use it (open, type, send, the result), inline in the reply, not only a path or a
  description ("provenimi to a zobraz ako to vyzerá a používa sa to v obrázkoch vždy to tak rob", 2026-12-13, about
  the T3 cez mesh window).
- **He gives feedback in rounds**, often as a screenshot with one sentence. Fix exactly what it
  shows, and do not add anything extra.
- **Changes in his personal projects** (karchi-os, karchi-skills) are committed straight to `main` and pushed:
  no branches or pull requests, they only piled up (2026-10-19). Work projects get their own workflow, not yet
  agreed. Desktop changes belong in his distro (KarchiOS), not just on one computer, and he wants to hear
  whether a change works right away or only after a restart.

## Finding and moving his files

His files are spread over x270, asus, dell, e540, folder backups of old machines and external disks. On
2026-10-24 "do you have the songbook files and some SQL dumps here?" took five rounds and ended with "wtf,
all it took was for me to word it right". One short request should be enough: work out what it is for
(that time: real data in the test site on dell) and get there in one go.

- **His home folder holds four folders** (2026-12-17): Downloads, Work, school, osobné. Downloads is a place things pass
  through, 7 days and gone, with no folder of an app in it ("why do I have weft in Downloads"). Details in `stroje.md` of karchi-skills.
- **"Do you have X?" means "find X wherever I keep it".** Before saying it is not there, read the project
  memory files themselves (not just the index; another thread may have changed them), then search every
  machine you can reach. Reading on his machines is part of the request; changing anything there still
  needs his word.
- **Search all of it.** On btrfs `/home` is its own mount, so `find / -xdev` skips it: search each mount
  from `findmnt` and any plugged-in disk. Match names case-insensitively, with and without diacritics.
- **"The asus backup" is a folder, not the machine**, e.g. `~/ZALOHA-ASUS-Vivobook_2026-10-10` on x270.
- **Check the content, not the name.** A `.sql` file is the dump he wants only if it holds that project's
  tables and data.
- **"Move it" means copy it there and finish the job.** Keep the source until he says to delete it, then do
  what the data is for (a dump: import it into the test database and run the migrations). Do not answer
  with a menu of options; "compare and I'll decide" is for choosing tools and designs. If the real source
  cannot be reached (a disk that is not plugged in), do everything else and end with one sentence on what
  is missing and the one thing he has to do.

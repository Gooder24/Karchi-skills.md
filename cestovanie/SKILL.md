---
name: cestovanie
description: Internet for Karchi's x270 notebook and phone abroad. Use whenever he says he is going abroad (Amerika, USA, San Francisco, Ázia, do sveta, mimo EÚ, na výlet, dovolenka) with the x270 or asks about an eSIM, roaming or a SIM for a trip, and before he buys a SIM or a modem for travel.
---

# Cestovanie: internet for x270 and phone abroad

Karchi asked on 2026-12-17 to be reminded of this whenever he says he is going to America or anywhere in the
world with an eSIM and the x270. Tell him unasked, in this order, with today's prices checked again (they are
from 2026-12-17).

## The x270 modem

- The x270 has a Fibocom L831-EAU (firmware L831_V2E.0C.00.10): LTE bands 1, 3, 7, 8, 20, 28 and 3G bands 1, 8
  only, no voice calls, a physical micro-SIM slot only (Lenovo X270 user guide: no nano-SIM adapters; a
  triple-cut SIM broken out to micro size fits), no eSIM. LTE goes through `karchi-net` (LTE off by default,
  a daily data limit, 50 MB on 2026-12-17: raise it before a trip that will use LTE).
- **EU (zone 0/1):** works with his Slovak SIM as at home. Telekom GOLD EASY (12 € / 100 GB per 30 days, bought
  December 2026) allows 17.74 GB a month in EU roaming, then about 1.40 € per GB.
- **USA (San Francisco):** does not work with any SIM: US carriers use bands 2, 4, 5, 12, 13, 66, 71, which the
  L831-EAU has none of. No firmware or setting changes that; it is the radio hardware.
- **Asia:** depends on the country and carrier (China shares bands 1, 3, 8; check the carrier's bands before the
  trip, for example on Wikipedia's "List of LTE networks in Asia").

## Two ways to have internet in the USA

1. **eSIM in the phone, hotspot to the x270.** The simplest for one trip: a travel or US eSIM in his phone (if
   it supports eSIM) and the x270 on its Wi-Fi hotspot. An eSIM never goes into the x270.
2. **Swap the modem for a Sierra Wireless EM7455 (Lenovo).** LTE bands 1, 2, 3, 4, 5, 7, 8, 12, 13, 20, 25, 26,
   29, 30, 41: AT&T, T-Mobile and Verizon in the USA, and Telekom at home, so it replaces the L831-EAU for good.
   It lacks bands 66 and 71 (weaker T-Mobile outside cities) and 5G. Buy the Lenovo-labelled card with FRU
   **01AX748**, the X270's own (about 20-35 € used, eBay, AliExpress, Bazoš): Lenovo's PSREF for the X270 lists
   the EM7455 as its WWAN option, so the BIOS whitelist lets it in. FRU 00JT542 is the same card for the
   X260/T460 (same USB ID 1199:9079) and most likely works too, but no Lenovo document confirms it for X270. The Dell DW5811e (also EM7455, about 12 €) needs a USB ID change to pass
   the whitelist and one such card was bricked doing it; only on his yes. Swapping is 10 minutes: bottom cover,
   two antenna cables, same M.2 slot. Then put a physical US prepaid SIM (AT&T, T-Mobile, Mint) or a physical
   travel SIM in it. After the swap check it in ModemManager (`mmcli -m any`) and in `karchi-net`.

## Roaming outside the EU on his Telekom SIM

Telekom "do sveta" packs (price list part A from 2026-10-27): 3 GB / 7 days 8 €, 5 GB / 30 days 16 €, 10 GB /
30 days 22 €, SMS `3 GB DO SVETA` (or 5, 10) to 12330 or in the Telekom app. The USA, Switzerland, Japan,
Thailand are in that group; the UK is not (EU rules there until 31. 12. 2026, then zone 2,
whose packs this price list does not name). Turn on LTE only after the pack is active: without it data
there costs the standard roaming price. These packs are useful in the phone, or in the x270 only with the
EM7455.

Sources: Fibocom L831-EAU datasheet (manualshelf), Lenovo PSREF ThinkPad_X270_Spec.PDF (WWAN options),
Lenovo X270 user guide (SIM tray), Wikipedia "Cellular frequencies in the
United States", Telekom price list part A from 2026-10-27, Arch Wiki "ThinkPad mobile internet".

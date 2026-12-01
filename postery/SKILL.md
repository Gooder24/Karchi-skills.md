---
name: postery
description: Design and render a film, event or school poster using the 20 film-poster references Karchi chose from Gawx's “The Death Of The Movie Poster”. Seven families cover Polish School, Czechoslovak 60s, American cut paper, Japanese type and obi, Korean layers, Iranian illustration and modernist grids. Use when he asks for a plagát, poster, afiša or a poster using one of these references. Slides use prezentacie and app UI uses ukazka.
---

# Postery

Karchi selected 20 frames from Gawx's video (youtu.be/Ogb6M79S698) on 2026-12-01. The recipes in
`styly.md` refer to those frames. Keep reference images outside the repo. Use his source images or
original artwork in the poster.

## What makes a poster good (Gawx, in the video)

1. **A feeling, not an explanation.** It catches the film's atmosphere and must not retell the plot.
2. **Bold, risky, memorable** matters more than pretty.
3. **It belongs to one film only.** Swap in another film's title: if the design still works, it needs work.
4. **It earns a second look.** Something pays off only on the second look (the lens that is a face).

Three needs before the first line: **know the film** (its synopsis and its one object or gesture),
**references** (a family below, seen printed when possible), **constraints** (Gawx: it must exist
physically; here: it must print at its size). On the US cut-paper posters he names what makes them last:
three colours, rough shapes, the feeling of something handmade, the desire to make something beautiful.

## Decide the idea, then the composition

1. Write down what the film feels like and which gesture or object carries that feeling.
2. **Throw away the first idea.** Write the obvious picture, such as one candle in a window for a film about a
   candle in a window, and reject it: every other designer draws it too. Write two more ideas from a
   different angle, such as what the object costs the hero or who it is for. Keep the one where the object and
   its meaning become **one shape** the eye reads twice: the hero's head is the candle and the wax runs like
   tears; the flame is the father walking away. One sticker laid on a photo, such as a window pasted onto a
   cheek, is not that. In the blind test such ideas scored lowest.
3. Pick the family in `styly.md` and open its frames. Take its language (palette, print, type character,
   how the title meets the image), not a layout: no reference's composition should be traceable in yours.
   If Karchi leaves the style open, show the same subject in three families for his choice.
4. Sketch the largest masses at thumbnail size. Place the title and actual required information in
   relation to them. Test the title with the chosen face and weight, checking native-language copy. The
   title in the family's language leads; others stay small.
5. Use only the names and facts in the brief. Do not invent cast members, studios, running times or
   taglines to fill a credit block: judges found them and marked the poster down. A short credit block of
   the real names beats a long fake one.

## Build and render

1. Copy `sablona.html` next to the artwork. Set `<meta name="poster-size">`, `--w` and `--h` to the intended
   dimensions. Set `--paper` and up to three ink tokens and keep only the font families needed. Use the
   same palette for the photo filters, lettering, panels, outlines and layer shadows. A photo can use tonal
   mixtures from its separations. Reduce any photo that introduces an extra pigment.
2. The image comes from Karchi's photo, a licensed photo, simple SVG geometry or one image generated
   without text for this idea (“Generated source art” in `styly.md`). Do not assemble scenes from stock
   people: thresholded fotobank figures in hoodies and plaid shirts read as stock and break into blobs.
   Reduce every photo or generated image to the paper and inks with the photo preparation in `styly.md`.
   Use clean artwork or alpha masks for collages. Treat grit, edges and offset as features of specific materials:
   `.rough` adds fine edge displacement, `torn()` cuts the borders of a rectangular element, and `.grain`
   adds subtle texture where attached. Draw large irregularities into the shape. Give `ring()` a box sized
   for the lettering, and keep joined scripts in a single shaped run.
3. Run `bun ~/.work/karchi-skills/postery/render.ts <poster>.html` for a 2× PNG. Open the **PNG** and a
   140 px wide thumbnail. Give credits enough weight and size for the intended print. At 700 CSS px wide,
   use around 8 px or larger for small text and around 1 px or thicker for critical rules. Inspect glyphs,
   joining, closeness to edges and any small text at full size. For a print export, render to the printer's
   requested pixel dimensions. B1 at 150 dpi is about 4200 px wide, a factor of six from 700 CSS px.
4. Put the sample first beside its selected references, at the same height. A local comparison command is
   `magick <sample.png> <ref.png> -resize x700 -bordercolor '#777' -border 6 +append porovnanie.png`.
   Inspect the actual artwork within any wall photo. Compare image scale, palette relationships, the title
   hierarchy, contrast, the treatment of edges and the sense of print. Keep notes on the visible difference,
   adjust the poster, render again and inspect it. Show the requested visual in the thread with
   `html_preview` then `html_render` and give the PNG path.

## Check the poster

- The image and title have a legible relationship at 140 px wide, and the intended subject is recognisable
  even if the viewer initially misses the second reading.
- Swapping the title for a generic film makes the image lose an important connection to the story.
- The second-look detail is one quiet thing, still visible at 140 px, and keeps the film's genre. In the
  blind test, flames too small to see were missed, and large bright flames in both pupils read as horror.
  What passed was one small flame in one pupil, a fainter natural reflection in the other and the face in
  deeper shadow.
- The printed area uses a paper tone and up to three inks. Grain, tonal mixes and antialiasing can create
  intermediate pixels. Check the source palette as well as the render.
- Lettering has the family's character: the face, weight and how the title meets the image. Its position
  is the composition's own. Check fonts, character shapes and reading order in the render.
- Lay the poster next to the closest reference: if its masses and title sit where the reference's do, it
  is a copy; redo the composition. Every name and fact on it comes from the brief.
- The surface reads as print: no soft gradients, glows, cloud noise or glossy photo realism left from a
  render or an image model.
- Texture has a specific job. Flat type, tiny credits and a fine grid should still be crisp. Check that the
  reference's room lighting, wall borders and camera perspective have stayed outside the design.

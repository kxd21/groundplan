# Writing UI text

Short, plain, and the same word for the same thing. Read this before adding any text to a screen.

## Rules

1. **One sentence per hint.** If it needs more, move it behind an ⓘ or a folded "More" row.
2. **Labels name the thing.** "Scale", not "Drawing scale". Don't repeat the section heading.
3. **Buttons start with a verb.** "Save PDF", "Build stage", "Restore starter gear".
4. **Problems say what's wrong, then the fix.** "Doesn't fit. Try a smaller scale."
5. **Empty states point to the next step.** "No gear yet. Drag an item from the library."
6. **Sentence case** for headings, captions and buttons. No all-caps.
7. **US spelling**: Color, Center, Meters, Gray, catalog, canceled.
8. **No filler.** Drop "simply", "just", "please note", "in order to", and long dashes.
9. **Calm pages.** Sensible defaults first. Fold advanced options away. One black primary button per dialog.

## One word per idea

| Use | Not |
| --- | --- |
| gear | equipment |
| plan (the document and its canvas) | drawing |
| item (one thing on the plan) | piece |

"Drawing" is still right for a CAD or PDF underlay ("Replace drawing…") and for the act of drawing ("Drawing the curve…").

Code names, ids, stored keys and file names keep their old words. Only the text people read changes.

The rules above are checked by `tools/copy-test.ts` (part of `npm test`).

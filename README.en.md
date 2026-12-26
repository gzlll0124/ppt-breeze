# ppt-breeze

[中文说明](README.md) · [Download the skill](https://github.com/gzlll0124/ppt-breeze/releases/latest/download/ppt-breeze.zip) · [Get started](#get-started) · [Agent instructions](SKILL.md) · [Sources and credits](SOURCES.md)

ppt-breeze is a Codex skill for building editable presentations with speaker notes. Give it a paper, an audience and a time limit. It plans the talk around the question the audience needs to answer, chooses a layout for each slide and reviews the projected pages in sequence.

## Three talks to try

![PowerPoint exports of two research talks and a seat assignment exercise. The waveforms and frequency plots are adapted from Abbott et al. (2016).](examples/overview.png)

| PowerPoint file | Opening question | What to look for |
| --- | --- | --- |
| [GW150914](examples/gw150914.pptx) · 8 slides | Could noise produce a matching chirp at two detectors? | On slide 3, locate the rising ridge in both panels before reading the frequency scale. |
| [Can We Sit Together?](examples/coach.pptx) · 4 slides | With twelve seats open, why is there no pair? | Choose two seats on slide 1. Turn to slide 2 to see what separates 3B and 3C. |
| [Willow](examples/willow-live.pptx) · 9 slides | Can adding more physical qubits protect one logical qubit? | Start the slide show on slide 2. Reveal three arrays of 9, 25 and 49 sites before introducing the equation. |

[GW150914 credits](SOURCES.md#gw150914) · [Static Willow deck](assets/willow.pptx) · [Theater training in Chinese](assets/theater.pptx)

## Get started

You need Codex and **Node.js 18 or later**. Choose a maintained LTS release. The export tools include their dependencies.

**Ask Codex to install it.** Download [ppt-breeze.zip](https://github.com/gzlll0124/ppt-breeze/releases/latest/download/ppt-breeze.zip). For the full source and extra examples, select **Code → Download ZIP** on GitHub. Place the archive in an empty project folder, open the folder in Codex and send the following request.

> Install ppt-breeze from the ZIP in this project into my personal Codex skills directory.

**To install it yourself**, extract the archive and locate the folder that directly contains `SKILL.md`. Rename that folder to `ppt-breeze` if necessary. Copy it to your [personal skills directory](https://learn.chatgpt.com/docs/build-skills). The resulting file should be `~/.agents/skills/ppt-breeze/SKILL.md`. Back up an existing installation first and keep just one active copy.

**Start a new conversation** and attach the source material. If the skill does not appear, check the folder structure and restart Codex.

> Use $ppt-breeze for a nine-minute journal club in English. The audience knows error correction. Help them distinguish evidence for error suppression, memory lifetime and real-time decoding. Use editable charts and equations. Put the fit details in the notes.

> Use $ppt-breeze to review this deck. First look at the projected pages without reading my notes. Then cross-check the claims against the source. Show me the three most consequential changes and keep the original intact.

## Try a two-line title

The [seat exercise](assets/coach.story.json) starts with twelve empty seats and a family asking to sit together. Read the opening and closing aloud before choosing which words to emphasize.

```sh
node scripts/ppt-breeze.mjs compose assets/coach.story.json seat-demo
```

For `Can We Sit\nTogether?`, the [story](assets/coach.story.json) uses `{"text":"Together?","scale":1.10,"italic":true}` in `evidence.titleFocus`. The line break changes what the audience looks for on the seat map. Both lines remain in one editable PowerPoint shape. In a deck, put `titleFocus` beside `title` on a cover, closing page or spread. The phrase must match one complete line.

The default scale is 1. A short phrase may use up to 1.25. Use `"italic":false` for an upright reading. Keep numbers, codes and Chinese text upright and check the actual font on the presentation computer. Place a title in an unfilled spread region with room for both lines. Avoid marking the same title with `emphasis`. Omit the option to retain the regular layout.

Prefer Title Case for new English slide titles. Keep the spelling of names, quoted titles, variables and units. A single upright line often works best. The suggestions in `sequence.md` leave the manuscript intact. If you accept one, update any linked emphasis, checks and click cues, then inspect the new line breaks.

## Requirements

**Node.js 18+ is enough to build a local presentation from a prepared story.** We recommend a maintained LTS release. The export scripts include their dependencies and produce an editable PPTX, speaker notes and an offline preview without an npm install, an account or a remote API. Reading source material and developing a new talk with Codex still requires access to Codex.

| Optional task | Tools |
| --- | --- |
| Extract the text layer of a PDF | Python 3.9+ with a compatible version of `pypdf`. Scans need separate OCR. |
| Extract figures from a DOCX | Python 3.9+ standard library. Extracting text from DOCX and PPTX files needs only Node.js. |
| Split a compound figure | `jpegtran` or `sharp`, depending on the [image format and crop](references/panels.md). |
| Try locally installed fonts | PowerShell on Windows, `fc-list` on Linux or macOS, or `system_profiler` on macOS. You can also specify installed fonts directly. |
| Export slides automatically for visual review | Windows, PowerShell and desktop PowerPoint. On other platforms open the generated `preview.html` or supply slide images from another presentation application. |

## What to look for

Read the titles alone. The findings should carry a research talk from its opening problem to an answer. Keep a genuine question when the audience needs to make a choice. Remove redundant banners and labels, then check the shape and spacing of equations at presentation size. Set `"paper":"warm"` or `"paper":"gray"` at the top of a story to try a subtle tint. White remains the default.

![The opening slides of the Willow talk and the Chinese theater training exercise.](assets/two-talks.png)

![A keyed device diagram, a hand-drawn decoding protocol, a native grouped bar chart, and a lifetime plot with individual error bars.](assets/pages.png)

The [Willow talk](assets/willow.pptx) starts with the physical layout of one logical qubit. The same sites and colors serve a second purpose on slide 3, where the legend explains each role. On slide 4, move a node within its group to see the connectors follow it. On slides 6 and 7, open **Edit Data** to inspect the two embedded workbooks. The lifetime ratio uses 291 and 119 microseconds. The proposed test at the end asks what a real-time decoder could achieve at a larger distance.

The talk draws on [Google Quantum AI and Collaborators, Nature (2025)](https://doi.org/10.1038/s41586-024-08449-y) and [Supplementary Table S1](https://arxiv.org/pdf/2408.13687#page=13). Site positions and quantitative results are redrawn from those sources.

The [theater example](assets/theater.pptx) uses a fictional venue and simulated admission counts. It starts with a late guest and ends with a question for the trainee. The answer is in the speaker notes. The colors come from a theater curtain and a printed program.

## Rebuild the examples

Run these commands in a writable copy of the skill in your project. Pick fresh output folders on each run. When using an installed copy, give the full paths to scripts and inputs and keep output in the project.

```sh
node scripts/ppt-breeze.mjs layers assets/willow.story.json
node scripts/ppt-breeze.mjs compose assets/willow.story.json talk
node scripts/ppt-breeze.mjs check talk/deck.json talk/slides.pptx
node scripts/ppt-breeze.mjs present talk/deck.json assets/willow.beats.json live
node scripts/ppt-breeze.mjs check-present talk/deck.json assets/willow.beats.json live

node scripts/ppt-breeze.mjs layers assets/theater.story.json
node scripts/ppt-breeze.mjs compose assets/theater.story.json theater
node scripts/ppt-breeze.mjs check theater/deck.json theater/slides.pptx
```

Open `talk/slides.pptx` for the static master, `talk/preview.html` for the offline preview, or `live/present.pptx` for the nine-slide presentation with six clicks on three slides. The 15 pages in `live/steps.pptx` preserve intermediate states for viewers without animation support. The [story file](assets/willow.story.json), [click cues](assets/willow.beats.json) and [layout decisions](assets/willow.brief.json) are separate.

For local font trials, run `node scripts/try-type.mjs talk/deck.json type-trials`. Compare the same opening, longest headline, mixed-language labels and number columns. Copy the selected `faces` into the story, then regenerate. The skill distributes no fonts. Use `language` set to `en` or `zh` for output labels. The source text determines the language of the talk.

### Review the projected slides

On Windows with desktop PowerPoint, export images in PowerShell.

```powershell
.\scripts\render_powerpoint.ps1 -Source talk/slides.pptx -OutDir renders
```

Alternatively, export the same static deck to 16∶9 images of equal size and name them `page-01.png`, `page-02.png` and so on inside `renders/`. JPEG works for viewing. Brightness sampling requires supported PNG files. Without a render manifest, check the version by hand. Run the following commands to review and revise the deck.

```sh
node scripts/ppt-breeze.mjs critique talk/deck.json review --brief assets/willow.brief.json --renders renders --pptx talk/slides.pptx --beats assets/willow.beats.json
node scripts/ppt-breeze.mjs polish talk/deck.json revised --review review/critique.json
node scripts/ppt-breeze.mjs check revised/deck.json revised/slides.pptx
```

Without images, omit `--renders renders` and use `review/critique.md`. With images, start with `review/wall.html`. Inspect the opening, the closing and adjacent pages. A sudden change in brightness may be a photograph, a chapter break or an unintentional jump. Keep deliberate contrasts. Check the sources, the chart axes and the delivery file in a separate pass. Most diagnostic messages and the detailed reference guides are in Chinese.

In the contact sheet, select `并排看首尾` to see just the opening and closing. Check whether the final evidence answers the first question. With [a target on a figure](references/turns.md#先找再解释), look for the detail first, then select `显示读图位置` to see where the author meant you to look. These marks stay out of the presentation.

Check for captions that repeat what the viewer can already see and labels that interrupt a thought. Keep each unit beside its axis. If several paragraphs stop short in the same column, inspect the rendered text before widening anything. An illustrated page can use [a short gradient](references/turns.md#让纸色沿一边平缓变化) to bring the paper tone up to the edge of the artwork.

## Scope and verification

[Data and privacy](PRIVACY.md)

The agent reads and edits the material. Scripts handle export, selected arithmetic checks, geometric checks and comparison of the generated package with its source. They cannot decide what the paper proves. Slides allow one native chart each. Column and line charts support two to four series on shared axes. Numeric XY plots and horizontal uncertainty plots use a single series. Office Math covers common fractions, scripts and operators. Changes made in PowerPoint do not write back to source JSON.

The local build was tested on Node.js 18.0.0. The examples were rendered with PowerPoint 16 and WPS 12 on the same Windows computer. Font substitutions, playback on other platforms and online imports can differ. The installable ZIP omits development tests. In a source checkout with `tests/`, run `node --test` on a recent Node.js version and `python -B -X utf8 tests/test_extract_figures.py`. See [third-party notices](vendor/LICENSES.txt) and [design references](README.md#参考与依赖).

# PPT Breeze

[中文说明](README.md) · [v0.5.1](https://github.com/gzlll0124/ppt-breeze/releases/tag/v0.5.1) · [Authoring guide](SKILL.md) · [Privacy](PRIVACY.md)

**Turn papers, notes and data into editable PowerPoint presentations in English or Chinese.** PPT Breeze is a Codex skill for research talks. It pairs each claim with evidence, lays out charts and equations, and puts derivations and supporting details in speaker notes. It also supports teaching, training and business presentations.

## Get started

Ask Codex to install the skill by name.

```text
Install the ppt-breeze skill from GitHub.
```

The repository is [`gzlll0124/ppt-breeze`](https://github.com/gzlll0124/ppt-breeze). The skill is called `ppt-breeze` and lives at the repository root. If search fails or returns several matches, specify the source directly.

```text
Install ppt-breeze from the root of https://github.com/gzlll0124/ppt-breeze, check Node.js and verify PPTX export.
```

Start a new conversation, attach your material and type `$ppt-breeze`. Specify **the audience, duration, language and what listeners should remember or decide**. Include the presenter’s name, brand guidelines or color preferences if relevant. If the skill is missing, check the folder structure and restart Codex.

<details>
<summary>Installation details, offline ZIP and optional Codex plugin</summary>

Choose one installation method. Back up an existing copy before updating and keep only one version active.

- **From the repository.** Check the [repository name](https://github.com/search?q=ppt-breeze+in%3Aname&type=repositories) and confirm that the root [SKILL.md](SKILL.md) declares `name: ppt-breeze`. With the GitHub installer bundled with Codex, pass `--repo gzlll0124/ppt-breeze --path . --name ppt-breeze`. The path `.` requires an explicit installation name.
- **Manual installation.** Download [ppt-breeze.zip](https://github.com/gzlll0124/ppt-breeze/releases/latest/download/ppt-breeze.zip). Extract the `ppt-breeze` folder into your [Codex skills directory](https://developers.openai.com/codex/skills). The documented entry point is `~/.agents/skills/ppt-breeze/SKILL.md`. If your client uses `$CODEX_HOME/skills` (usually `~/.codex/skills`), place the folder there instead. Restart and check that only one copy appears in the skills list.
- **Codex plugin.** If your CLI supports `codex plugin`, you can install from the [GitHub marketplace](https://github.com/gzlll0124/ppt-breeze/tree/marketplace) maintained in this repository. This source is independent of the official OpenAI directory.

```sh
codex plugin marketplace add gzlll0124/ppt-breeze --ref marketplace
codex plugin add ppt-breeze@ppt-breeze-github
```

Open a new conversation and choose PPT Breeze in the skills list. The plugin’s skill may appear as `ppt-breeze:ppt-breeze`.

</details>

## Workflow

| Stage | What happens |
| --- | --- |
| 1. Read the material | Identify the audience and purpose. Check numbers, units and sources. |
| 2. Plan the argument | Read the titles in sequence. Merge redundant steps and close with the main finding that answers the opening question. |
| 3. Edit the text | Keep key numbers and essential conditions on screen. Move derivations and supporting detail into the notes. |
| 4. Test the design | Use real content on the cover, the hardest slide and the close. Check the size of a short title and the space above its supporting sentence before settling on type and color. |
| 5. Build each slide | Use [editable branches](references/routes.md) to explain decisions. [Extract the relevant panels](references/panels.md), highlight the [comparison](references/turns.md#表格留多少空间) and keep tables, charts and equations editable where possible. |
| 6. Critique | Check claims against visible evidence. Review repeated figures, disconnected numbers, equation proportions and paper color. Decide which suggestions apply. |
| 7. Polish | Revise the affected material and [revisit earlier feedback](references/review.md#让每条意见有下文) using both renders. Preserve intentional asymmetry. |
| 8. Check delivery | Open the exported file in the target app. Check the text, [error bars and labels](references/errors.md), equations, [transparent edges](references/panels.md), notes and final reveal. |

## Deliverables

- **Editable PPTX** with text, tables, charts and supported equations. [Interval plots](references/errors.md) include a native chart for PowerPoint and an editable drawing for compatible fallback readers. Photos and screenshots stay as images.
- **Speaker notes and an offline preview**. Open `preview.html` to read the talk alongside the slides. Edit `deck.json` to rebuild the deck.
- **Optional staged presentation** with click-driven reveals, a complete static deck and a version that expands each step onto a separate slide.

## Three decisions in a research talk

- **Does the chart support the headline?** [Bind a comparison](references/format.md) to the two readings on screen. Check units, direction, relative changes and rounding. For a trend, [check the variables and readings in the figure](references/art-direction.md). Verify fitted estimates against the paper.
- **Can the audience see the evidence?** [Isolate the relevant panels](references/panels.md). Use a detail view only if the audience needs the overview too. Keep [labels and keys](references/figure-labels.md) close to the marks they identify.
- **What makes a reference slide work?** [Study its composition](references/layout-study.md) to identify what draws the eye and what needs a shared baseline. Use your own evidence to [compare two layouts](references/compare-layouts.md). Reuse the opening composition if it makes the answer easier to see. Give a final comparison room to stand on its own when needed.

## Requirements

Use **Node.js 18 or later**, preferably a supported LTS version. The export tools include their dependencies. Building a prepared manuscript locally works offline without `npm install`, a separate account or an API key. Reading and writing with Codex requires access to Codex.

| Optional task | Requirements |
| --- | --- |
| Read a PDF text layer | Python 3.9+ with a compatible version of `pypdf`. Scans need OCR first. |
| Extract figures from Word | Python 3.9+ standard library. Node.js alone handles text extraction from DOCX and PPTX. |
| [Split figures or crop illustrations](references/panels.md) | `jpegtran` or `sharp` depending on the source. Making a transparent curved edge requires `sharp`. Embedding an existing PNG needs neither. |
| Export slide images automatically | Desktop PowerPoint with PowerShell on Windows, or [LibreOffice and Poppler](references/art-direction.md#从实际-pptx-复看) locally. |

## Guides and limitations

[File formats and commands](references/format.md) · [Editing](references/editing.md) · [Typography and color](references/style.md) · [Charts](references/series.md) · [Equations](references/equations.md) · [Diagrams](references/routes.md) · [Reveals](references/motion.md) · [Review](references/review.md)

Each slide can contain one native data chart. Grouped column and line charts support two to four series on shared axes. [Office Math](references/equations.md) supports fractions, scripts, square roots, sums, norms, common functions and short upright labels. Check type and color in the target viewer. Rebuilding an existing presentation changes the layout. After editing data in PowerPoint, check the related headlines, labels and source file. The detailed guides and most diagnostics are in Chinese.

## Credits

The workflow draws on [PPT Master](https://github.com/hugohe3/ppt-master), [Taste Skill](https://github.com/Leonxlnx/taste-skill), [Hallmark](https://github.com/Nutlope/hallmark), [Frontend Slides](https://github.com/zarazhangrui/frontend-slides) and [Impeccable](https://github.com/pbakaus/impeccable). PPT Breeze runs independently.

The export tools bundle PptxGenJS, JSZip and related components. See the [third-party notices](vendor/LICENSES.txt). Remove confidential material before [reporting an issue](https://github.com/gzlll0124/ppt-breeze/issues).

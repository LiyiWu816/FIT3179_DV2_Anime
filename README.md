# The Anime Effect

**From Japanese studios to Malaysian screens** is a single-page data story by Liyi Wu for FIT3179 Data Visualisation 2 at Monash University Malaysia. The assigned topic is anime. The story starts with the Malaysian audience and follows commercial connections, production and viewing habits. All four chapters can be read by scrolling.

## Four chapters

1. **Global Reach** pairs Malaysia’s reported viewing share with Japan’s reported contracts in Southeast Asia. A separate ten-market survey gives international spending context.
2. **Change over Time** follows the domestic and overseas market, tracks TV titles by release year and compares studio counts, scores and genre tags across two ten-year periods.
3. **Genres and Studios** compares credited titles and ratings. A studio or genre can be common without ranking highly by mean score.
4. **The Viewer Experience** follows how often people watch, what they enjoy and how surveyed viewers describe spending, brands and live-action adaptations. Malaysia was outside this survey.

## Files and technologies

| Path | Purpose |
| --- | --- |
| `index.html`, `style.css`, `story.js` | Story, responsive layout, chart embedding, linked highlights and navigation |
| `specs/` | Sixteen readable Vega-Lite JSON specifications, linked from Sources and methods |
| `data/` | Frozen plotting data, survey values, derived tables and source notes |
| `data/provenance/` | Natural Earth reference-city coordinates and the upstream tracker licence notice |
| `assets/` | Local fonts with licences, two editorial illustrations and two credited photographs |
| `vendor/` | Vega 5.33.1, Vega-Lite 5.23.0 and Vega-Embed 6.29.0 with licences |
| `DATA_AUDIT.md` | Source evidence, survey bases, transformations and limits |
| `CHECK_PROJECT.py`, `CHECK_SCHEMA.cjs`, `CHECK_BROWSER.cjs` | Data and site checks, schema validation and real-browser regression tests |
| `START_HERE.txt`, `.nojekyll` | Preview instructions and static Pages configuration |

The site uses HTML, CSS, JavaScript and the vendored chart libraries. There is no build step. An HTTP server serves all chart, image and font resources locally. External source links require an internet connection.

The public package includes the processed plotting tables and the supplied hand-drawn sketch in `Sketch.pdf`. Individual title records are kept in the private verification archive.

## Local preview

Extract the ZIP. Open the folder containing `index.html` in VS Code and run the following command in its terminal.

```powershell
py -m http.server 8179 --bind 127.0.0.1
```

Open [the local preview](http://127.0.0.1:8179/). Keep the terminal running and use Ctrl+C to stop it. If 8179 is occupied, change the port in both places. Use `python` or `python3` where appropriate. A direct file preview can prevent the browser from fetching chart data. If a chart fails, check the browser console and confirm that the server root contains both `specs/` and `data/`.

## Reading and interaction

The hero links go to charts 01, 02 and 04 and restore the relevant Malaysian or 2024 highlight. Other chapter and chart links simply move the reader.

| Shared choice | Linked charts |
| --- | --- |
| Market in the reach and contracts maps | 01, 02 |
| Country in the dentsu survey | 03, 12, 15 |
| Catalogue year | 05, 06, 07 |
| Studio | 08, 09, 10 |
| Genre | 07, 11 |

A shared choice emphasises the corresponding marks. The linked charts keep their own units and populations. When a source lacks the chosen value, its view shows the coverage limit. Choosing an entity with a chart control or by selecting a supported mark applies a local override. Other charts still follow their own settings. **No highlight** clears emphasis locally. **Reset to shared** reconnects the chart. Chart 02’s destination list is a reading aid. Chart 16’s answer buttons and slices select the same response, and **Show overview** restores the combined share of viewers who expressed excitement.

## Data sources and limitations

Statista reports viewing among surveyed TV or digital-video viewers. AJA counts reported contracts and estimates broad end-user spending. dentsu reports viewing frequency for all respondents and other measures for surveyed anime viewers. The MyAnimeList-derived seasonal TV catalogue covers tracked titles. Studios and genres can overlap. Natural Earth supplies geography. See the [data audit](DATA_AUDIT.md) for source links, calculations, the four smaller Statista samples and the post-deadline publication of AJA’s preliminary 2025 figures.

## Media and technical references

Asanagi’s [animation filming apparatus photograph](https://commons.wikimedia.org/wiki/File:Animation_filming_machine_desk_top_2023-09-14.jpg) is released under CC0 1.0. PeaceSeekers’ [Comic Fiesta photograph](https://commons.wikimedia.org/wiki/File:Comic_Fiesta_2023_exhibition_hall_aerial_view.jpg) is licensed under CC BY 4.0. The web copies are resized and cropped for display. Full credits and licence links appear with the photographs. The [FIT3179 multiple visualisations example](https://fit3179.github.io/Vega-Lite/5_multiple_charts_html/) is the teaching reference for embedding several views on a single page.

## Verification

Run these in a second terminal from the site root. The data validator uses Python 3 and its standard library.

```powershell
py CHECK_PROJECT.py
node --check story.js
node --check CHECK_BROWSER.cjs
```

The default check validates the public tables and their internal calculations. To also rebuild the catalogue figures from the 3,777 individual records, supply the original private CSV from outside this repository.

```powershell
py CHECK_PROJECT.py --title-records "../private-archive/mal_title_fields_2006_2025.csv"
```

For schema and browser checks, use Node.js 24 with desktop Chrome and Edge. Install test-only Node packages outside the website. For example, in PowerShell:

```powershell
$testTools = Join-Path $env:TEMP 'fit3179-validation'
npm install --prefix $testTools playwright ajv@8.17.1 vega-lite@5.23.0
$env:NODE_PATH = Join-Path $testTools 'node_modules'
node CHECK_SCHEMA.cjs
$env:DV2_URL = 'http://127.0.0.1:8179/'
node CHECK_BROWSER.cjs chrome
node CHECK_BROWSER.cjs msedge
```

The optional argument to `CHECK_SCHEMA.cjs` is the local path to the official Vega-Lite 5.23.0 schema. Browser tests default to port 8000 when no URL is set. Set `DV2_URL` to test a different port or repository subdirectory. The suite checks the sixteen rendered charts, selection states, fixed findings, tooltips, keyboard and simulated touch input, seven viewport widths, resource failures and console messages. Schema validation and browser rendering are separate checks.

## GitHub Pages

Place the contents of this folder at the root of the chosen publishing branch, including `.nojekyll`. In the repository’s **Settings → Pages**, choose **Deploy from a branch**, select that branch and **/(root)**, then save. The resulting project URL normally ends in the repository name. Keep the relative paths to data, specifications, fonts and libraries intact. The local subdirectory test exercises those paths. Publication and submission are separate steps.

## AI acknowledgement

OpenAI's ChatGPT was used to assist with research, data assessment and verification, data visualisation design, recommendations on chart selection, the development and evaluation of the narrative structure, refinement of written explanations, and iterative evaluation of the website.

OpenAI's Codex was used to assist with the generation and refinement of HTML, CSS, JavaScript and Vega-Lite code, including interactive features, responsive layouts, debugging and automated testing.

OpenAI's image-generation tools were used to create the original anime-style hero illustration and animation-workspace illustration. These illustrations are editorial artwork rather than photographic evidence or data visualisations.

The author is responsible for the accuracy of the submitted data, the final design decisions, the implementation and the interpretation of the visualisations.

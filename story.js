const byId = id => document.getElementById(id);

const groups = {
  reach: {label: "market", field: "iso", signals: {"01": "statistaMarket", "02": "contractMarket"}, shared: "MYS",
    labelFor: (value, row) => (row?.country ?? row?.destination ?? value) + (row?.smaller_sample ? " *" : "")},
  market: {label: "country", field: "country", signal: "focusMarket", shared: "Thailand"},
  studio: {label: "studio", field: "studio", signal: "focusStudio", shared: "J.C.Staff"},
  genre: {label: "genre", field: "genre", signal: "genreFocus", shared: "Fantasy"},
  year: {label: "year", field: "year", signal: "focusYear", shared: null}
};
const charts = new Map();
const ALL = "__all__";
const rowRequests = new Map();

async function fetchLocal(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(path + " returned HTTP " + response.status);
  return response;
}

function readRows(file) {
  if (!rowRequests.has(file)) {
    rowRequests.set(file, fetchLocal("data/" + file).then(async response =>
      file.endsWith(".csv") ? vega.read(await response.text(), {type: "csv", parse: "auto"}) : response.json()
    ));
  }
  return rowRequests.get(file);
}

function groupRows(rows, keyOf) {
  const index = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(row);
  }
  return index;
}

async function loadChoices(key) {
  if (key === "reach") {
    const [viewing, contracts] = await Promise.all([
      readRows("statista_country_2025.csv"), readRows("aja_contracts_2024.csv")
    ]);
    return {
      "01": new Map(viewing.map(row => [row.iso, row])),
      "02": new Map(contracts.map(row => [row.iso, row]))
    };
  }
  if (key === "market") {
    const rows = await readRows("dentsu_country_2025.csv");
    const markets = new Map(rows.map(row => [row.country, row]));
    return {"03": markets, "12": markets, "15": markets};
  }
  if (key === "studio") {
    const [periods, ranks, studios] = await Promise.all([
      readRows("studio_period_credits.csv"), readRows("studio_ranks.json"), readRows("mal_studios.csv")
    ]);
    const ranked = groupRows(ranks, row => row.studio);
    return {"08": new Map(periods.map(row => [row.studio, row])), "09": ranked, "10": new Map(studios.map(row => [row.studio, row]))};
  }
  if (key === "genre") {
    const [annual, ranks] = await Promise.all([readRows("mal_genres_by_year_2006_2025.csv"), readRows("genre_ranks.json")]);
    return {"07": groupRows(annual, row => row.genre), "11": groupRows(ranks, row => row.genre)};
  }
  const [annual, genreYears, changes] = await Promise.all([
    readRows("mal_yearly_2006_2025.csv"),
    readRows("mal_genres_by_year_2006_2025.csv"),
    readRows("mal_yearly_changes.csv.json")
  ]);
  const differences = new Map(changes.map(row => [row.year, row.difference]));
  return {
    "05": new Map(annual.map(row => [String(row.year), {...row, change: differences.get(row.year)}])),
    "06": new Map(annual.map(row => [String(row.year), row])),
    "07": groupRows(genreYears, row => String(row.year))
  };
}

function syncChoices(key, choices) {
  const group = groups[key];
  group.choices = choices;
  const values = new Set(Object.values(choices).flatMap(records => [...records.keys()]));
  const overview = new Option("No " + group.label + " highlight", "");
  const pickers = [...document.querySelectorAll('[data-shared="' + key + '"]')];
  for (const picker of pickers) {
    picker.replaceChildren(overview.cloneNode(true), ...options(values, value => nameOf(key, value)));
    picker.value = group.shared ?? "";
    picker.disabled = false;
    picker.addEventListener("change", event => {
      setShared(key, event.target.value || null);
    });
  }
  for (const [number, records] of Object.entries(choices)) {
    const chart = charts.get(number);
    const picker = chart.controls.querySelector('[data-local="' + key + '"]');
    const localOptions = document.createElement("optgroup");
    localOptions.label = "Choose for this chart";
    localOptions.append(...options(records.keys(), value => nameOf(key, value, records.get(value))));
    picker.replaceChildren(new Option("Follow shared selection", ""), new Option("No highlight", ALL), localOptions);
    if (number === "02") setupDestinations(chart, records);
    picker.disabled = false;
    refresh(chart);
  }
}

function setShared(key, value) {
  const group = groups[key];
  group.shared = value;
  for (const picker of document.querySelectorAll('[data-shared="' + key + '"]')) {
    picker.value = value ?? "";
  }
  for (const chart of charts.values()) if (chart.keys.includes(key)) refresh(chart);
}

function nameOf(key, value, record) {
  const group = groups[key];
  if (!group.labelFor) return value;
  const match = record ?? Object.values(group.choices ?? {}).find(rows => rows.has(value))?.get(value);
  return group.labelFor(value, match);
}

function options(values, labelFor) {
  return [...values].map(value => new Option(labelFor(value), value))
    .sort((a, b) => a.text.localeCompare(b.text, "en", {numeric: true}));
}

function setupDestinations(chart, records) {
  const list = byId("chart-02").querySelector(".contract-list");
  list.replaceChildren();
  chart.destinationLabels = new Map();
  for (const [iso, row] of records) {
    const item = document.createElement("li");
    item.dataset.destination = iso;
    const count = document.createElement("strong");
    count.textContent = row.contracts;
    item.append(row.destination + " ", count);
    list.append(item);
    chart.destinationLabels.set(iso, item);
  }
}

function effective(chart, key) {
  const group = groups[key];
  const local = chart.local.has(key);
  const value = local ? chart.local.get(key) : group.shared;
  return {local, value, record: group.choices?.[chart.number]?.get(value)};
}

// Independent questions have a private signal. Each control and data mark uses the same value.
function inspect(chart, value) {
  const control = chart.inspection;
  const option = control.choices.get(value);
  if (value && !option) return;
  control.value = value || null;
  if (control.select) control.select.value = value || "";
  for (const button of control.element.querySelectorAll("button[data-choice]")) {
    button.setAttribute("aria-pressed", String(button.dataset.choice === (value || "")));
  }
  if (chart.number === "16" && control.responses) {
    const conditional = control.responses.get("Excited only if creators involved");
    const regardless = control.responses.get("Excited regardless");
    control.output.textContent = value
      ? control.responses.get(value) + "% of surveyed anime viewers. " + option.dataset.note
      : (conditional + regardless) + "% expressed excitement. Of all surveyed anime viewers, "
        + conditional + "% wanted the original creators involved and " + regardless + "% were excited either way.";
  } else {
    control.output.textContent = option?.dataset.note || "Showing all reported values.";
  }
  if (chart.view) void queue(chart, () => applySignals(chart)).catch(reportControlError);
}

function setupInspection(chart, container) {
  const element = container.closest("article").querySelector("[data-inspect]");
  if (!element) return;
  const select = element.querySelector("select");
  const choices = new Map([...element.querySelectorAll("option, button[data-choice]")].map(el =>
    [el.dataset.choice ?? el.value, el]));
  chart.inspection = {element, choices, select, output: element.querySelector("output"), signal: element.dataset.inspect};
  select?.addEventListener("change", () => inspect(chart, select.value));
  element.addEventListener("click", event => {
    const button = event.target.closest("button[data-choice]");
    if (button) inspect(chart, chart.inspection.value === button.dataset.choice ? null : button.dataset.choice);
  });
  inspect(chart, select?.value || null);
}

function openStoryEntry(event) {
  const link = event.target.closest("a[data-entry]");
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const chart = charts.get(link.hash.slice(-2));
  const group = link.dataset.entryGroup;
  if (group) {
    chart.local.delete(group);
    setShared(group, link.dataset.entry);
  } else {
    inspect(chart, link.dataset.entry);
  }
}

function applySignals(chart) {
  if (!chart.view) return;
  if (chart.inspection) chart.view.signal(chart.inspection.signal, chart.inspection.value);
  for (const key of chart.keys) {
    const selection = effective(chart, key);
    const value = selection.record ? selection.value : null;
    const group = groups[key];
    chart.view.signal(group.signals?.[chart.number] ?? group.signal, key === "year" && value !== null ? Number(value) : value);
  }
  return chart.view.runAsync();
}

function queue(chart, operation) {
  // Serialize redraws and signal updates so a resize cannot finalize a view that is still running.
  chart.task = chart.task.catch(() => {}).then(operation);
  return chart.task;
}

// Compare shares from the same question. A subtraction gives percentage points.
function pointComparison(value, reference, label) {
  const gap = Number(Math.abs(value - reference).toFixed(1));
  if (value === reference) return "the same reported share as " + label;
  const distance = gap === 0 ? "less than 0.1 percentage point"
    : gap + " percentage point" + (gap === 1 ? "" : "s");
  return distance + (value > reference ? " above " : " below ") + label;
}

function compareRanks(rows, peers, countMetric, ratingMetric) {
  if (!rows) return "";
  const count = rows.find(row => row.metric === countMetric).rank;
  const rating = rows.find(row => row.metric === ratingMetric).rank;
  const tied = (metric, rank) => [...peers.values()].filter(pair =>
    pair.some(row => row.metric === metric && row.rank === rank)).length > 1 ? " (tied)" : "";
  const gap = Math.abs(count - rating);
  const comparison = gap ? "The rating rank is " + gap + (gap === 1 ? " place " : " places ")
    + (rating < count ? "higher." : "lower.") : "Both measures give the same rank.";
  return "Title count #" + count + tied(countMetric, count) + " · mean rating #" + rating
    + tied(ratingMetric, rating) + ". " + comparison;
}

function describeSelection(number, selections) {
  const market = selections.market?.record;
  const studio = selections.studio?.record;
  const genre = selections.genre?.record;
  const year = selections.year?.record;
  const reach = selections.reach?.record;
  switch (number) {
    case "01": {
      if (!reach) return "";
      const markets = groups.reach.choices["01"];
      const reference = markets.get(reach.iso === "MYS" ? "JPN" : "MYS");
      const sample = reach.smaller_sample && reference.smaller_sample ? " Both markets had smaller samples."
        : reach.smaller_sample ? " Smaller survey sample." : " Malaysia had a smaller sample.";
      const lead = reach.iso === "JPN" ? " This is the highest share among the 14 markets shown, " : " That is ";
      return reach.watch_tv_stream + "% of surveyed video viewers watched anime." + lead
        + pointComparison(reach.watch_tv_stream, reference.watch_tv_stream, reference.country) + "." + sample;
    }
    case "02": {
      if (!reach) return "";
      const markets = [...groups.reach.choices["02"].values()];
      const same = markets.find(row => row.iso !== reach.iso && row.contracts === reach.contracts);
      const rank = 1 + markets.filter(row => row.contracts > reach.contracts).length;
      const malaysia = groups.reach.choices["02"].get("MYS");
      const difference = reach.contracts - malaysia.contracts;
      const relation = same ? "tied with " + same.destination : Math.abs(difference)
        + (difference > 0 ? " more than Malaysia" : " fewer than Malaysia");
      return reach.contracts + " anime contracts reported for " + reach.destination + " in " + reach.year
        + ". Ranked #" + rank + " among the six destinations shown, " + relation + ".";
    }
    case "03": {
      if (!market) return "";
      const reference = groups.market.choices["03"].get(market.country === "Japan" ? "United States" : "Japan");
      return market.merch + "% of surveyed anime viewers spent over $200 on merchandise in the past 12 months. That is "
        + pointComparison(market.merch, reference.merch, reference.country === "United States" ? "the United States" : reference.country) + ".";
    }
    case "12": return market ? market.daily + "% daily · " + market.weekly + "% at least weekly. The gap of "
      + (market.weekly - market.daily) + " percentage points represents people who watched at least weekly but less than daily." : "";
    case "15": return market ? market.merch + "% spent over $200 on merchandise. On a separate question, "
      + market.brand + "% liked brands more when they offered anime-inspired products or promotions. Individual overlap is unknown." : "";
    case "08": {
      if (!studio) return "";
      const total = studio.early + studio.late;
      const share = count => (100 * count / total).toFixed(1) + "%";
      return total + " title credits · " + studio.early + " (" + share(studio.early) + ") in 2006–2015 · "
        + studio.late + " (" + share(studio.late) + ") in 2016–2025.";
    }
    case "09": return compareRanks(studio, groups.studio.choices?.["09"], "Output", "Average score");
    case "10": {
      if (!studio) return "";
      const missing = studio.total_anime - studio.rated_anime;
      return studio.total_anime + " tracked titles. The mean score of " + studio.average_score.toFixed(2)
        + "/10 covers " + (missing ? studio.rated_anime + " rated titles. " + missing
          + (missing === 1 ? " title lacked a score." : " titles lacked scores.") : "all of them.");
    }
    case "11": return compareRanks(genre, groups.genre.choices?.["11"], "Title count rank", "Average rating rank");
    case "06": return year ? year.unique_studios + " credited studios · mean title rating " + year.average_score.toFixed(2) + "/10 in " + year.year + "." : "";
    case "05": return year ? year.total_anime + " tracked titles · " + (year.change === undefined
      ? "no prior year in this series." : (year.change > 0 ? "+" : "") + year.change + " titles from the prior year.") : "";
    case "07": {
      if (!genre) return year ? "The column shows the share of tracked titles carrying each genre tag." : "";
      const row = genre.find(entry => String(entry.year) === selections.year.value);
      if (row) {
        const detail = row.genre_titles + " of " + row.tracked_tv_titles + " tracked titles (" + row.share_pct.toFixed(2) + "%).";
        const prior = genre.find(entry => entry.year === row.year - 1);
        if (!prior) return detail + " This is the first year shown.";
        const share = entry => 100 * entry.genre_titles / entry.tracked_tv_titles;
        return detail + " That is " + pointComparison(share(row), share(prior), String(prior.year)) + ".";
      }
      return genre[0].share_pct.toFixed(2) + "% in " + genre[0].year + " · "
        + genre.at(-1).share_pct.toFixed(2) + "% in " + genre.at(-1).year + ".";
    }
    default: return "";
  }
}

function refresh(chart) {
  const selections = {};
  const scope = [];
  for (const key of chart.keys) {
    const group = groups[key];
    const pick = effective(chart, key);
    selections[key] = pick;
    const picker = chart.controls.querySelector('[data-local="' + key + '"]');
    picker.value = pick.local ? pick.value ?? ALL : "";
    if (!group.choices) {
      scope.push("Shared " + group.label + " control " + (group.failed ? "unavailable." : "loading…"));
    } else if (pick.value && !pick.record) {
      const source = chart.number === "01" ? "the Statista viewing data shown here" : chart.number === "02" ? "the six AJA contract markets shown here" : "this chart’s coverage";
      scope.push(nameOf(key, pick.value).replace(/ \*$/, "") + " is outside " + source + ".");
    } else if (pick.value) {
      scope.push((pick.local ? "This chart" : "Shared") + " " + group.label + " · " + nameOf(key, pick.value, pick.record).replace(/ \*$/, "") + ".");
    } else {
      scope.push((pick.local ? "This chart" : "Shared") + " · no " + group.label + " highlight.");
    }
  }
  for (const [iso, label] of chart.destinationLabels ?? []) {
    label.classList.toggle("is-selected", selections.reach?.value === iso);
  }
  chart.controls.classList.toggle("has-local-selection", chart.local.size > 0);
  chart.controls.querySelector("button").disabled = chart.local.size === 0;
  const scopeText = scope.join(" ");
  const finding = describeSelection(chart.number, selections);
  if (chart.scope.textContent !== scopeText) chart.scope.textContent = scopeText;
  if (chart.finding.textContent !== finding) chart.finding.textContent = finding;
  if (chart.view) void queue(chart, () => applySignals(chart)).catch(reportControlError);
}

function createLocalControls(chart, container) {
  const controls = byId("chart-controls-template").content.firstElementChild.cloneNode(true);
  const status = controls.querySelector("[role=status]");
  const inputs = controls.querySelector(".chart-inputs");
  const reset = inputs.querySelector("button");
  controls.setAttribute("aria-label", "Chart " + chart.number + " selection");
  status.id = "chart-" + chart.number + "-selection";
  for (const key of chart.keys) {
    const label = document.createElement("label");
    label.textContent = groups[key].label + " highlight";
    const picker = document.createElement("select");
    picker.dataset.local = key;
    picker.setAttribute("aria-label", "Chart " + chart.number + " " + groups[key].label);
    picker.setAttribute("aria-describedby", status.id);
    picker.disabled = true;
    picker.add(new Option("Follow shared selection", ""));
    picker.addEventListener("change", event => {
      const value = event.target.value;
      if (value) chart.local.set(key, value === ALL ? null : value);
      else chart.local.delete(key);
      refresh(chart);
    });
    label.append(picker);
    inputs.insertBefore(label, reset);
  }
  reset.addEventListener("click", () => {
    chart.local.clear();
    refresh(chart);
    inputs.querySelector("select:not(:disabled)")?.focus({preventScroll: true});
  });
  container.before(controls);
  chart.controls = controls;
  chart.status = status;
  chart.scope = document.createElement("span");
  chart.scope.className = "selection-scope";
  chart.finding = document.createElement("span");
  status.append(chart.scope, " ", chart.finding);
  refresh(chart);
}

function handleMarkClick(chart, item) {
  const datum = item?.datum;
  if (!datum || (chart.number === "05" && !["symbol", "rect", "text"].includes(item.mark.marktype))) return;
  if (chart.inspection) {
    const value = chart.number === "04" ? datum.year : datum.attitude;
    if (value != null && chart.inspection.choices.has(String(value))) {
      inspect(chart, chart.inspection.value === String(value) ? null : String(value));
    }
    return;
  }
  const picked = chart.keys.flatMap(key => {
    const group = groups[key];
    const raw = key === "reach" ? datum.iso ?? datum.properties?.[chart.number === "01" ? "iso_a3" : "iso"] : datum[group.field];
    const value = String(raw ?? "");
    if (key === "reach" && datum.anchorRole === "origin") return [];
    return group.choices?.[chart.number]?.has(value) ? [[key, value]] : [];
  });
  if (picked.length) selectLocal(chart, picked);
}

function selectLocal(chart, picked) {
  const toggleOff = picked.every(([key, value]) => chart.local.get(key) === value);
  for (const [key, value] of picked) {
    if (toggleOff) chart.local.delete(key);
    else chart.local.set(key, value);
  }
  refresh(chart);
}

function reportControlError(error) {
  console.error("Unable to update chart selection", error);
}

function showChartError(container, error) {
  const box = document.createElement("p");
  box.className = "chart-error";
  box.setAttribute("role", "alert");
  box.textContent = "Chart unavailable. " + error.message;
  container.replaceChildren(box);
}

function fitView(spec, number, width) {
  if (spec.vconcat) {
    const axes = number === "06" ? 99 : 76;
    for (const panel of spec.vconcat) panel.width = Math.max(120, width - axes);
  }
  if (spec.projection) {
    const minimum = number === "02" ? 220 : 180;
    spec.height = Math.min(336, Math.max(minimum, Math.round(width * 0.55)));
  }
}

async function renderChart(chart, container) {
  const spec = await (await fetchLocal(container.dataset.spec)).json();
  if (chart.number === "16") {
    const responses = await readRows("liveaction.csv");
    chart.inspection.responses = new Map(responses.map(row => [row.attitude, row.share]));
    inspect(chart, chart.inspection.value);
  }
  let result;
  let drawnWidth;

  async function embed() {
    const width = container.clientWidth;
    if (result && width === drawnWidth) return;
    fitView(spec, chart.number, width);
    if (result) result.finalize();
    chart.view = null;
    result = await vegaEmbed(container, spec, {actions: false, renderer: "svg", hover: true});
    chart.view = result.view;
    if (chart.keys.length || chart.inspection) {
      chart.view.addEventListener("click", (_event, item) => handleMarkClick(chart, item));
      await applySignals(chart);
    }
    drawnWidth = width;
    container.dataset.rendered = "true";
  }

  await queue(chart, embed);
  if (!spec.vconcat && !spec.projection) return;
  let timer;
  const observer = new ResizeObserver(() => {
    if (container.clientWidth === drawnWidth) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      void queue(chart, embed).catch(error => {
        console.error("Could not resize chart " + chart.number, error);
        delete container.dataset.rendered;
        showChartError(container, error);
      });
    }, 100);
  });
  observer.observe(container);
}


const navigation = document.querySelector(".chapter-nav");
new ResizeObserver(() => {
  document.documentElement.style.setProperty("--chapter-clearance", (navigation.offsetHeight + 8) + "px");
}).observe(navigation);

const chapterLinks = [...document.querySelectorAll(".chapter-nav [data-chapter]")];
const chapters = [...document.querySelectorAll("section.chapter")];
let framePending = false;

function updateNavigation() {
  framePending = false;
  const guide = window.innerHeight * 0.3;
  const active = chapters.find(section => {
    const bounds = section.getBoundingClientRect();
    return bounds.top <= guide && bounds.bottom > guide;
  });

  for (const link of chapterLinks) {
    const current = link.dataset.chapter === active?.id;
    link.classList.toggle("active", current);
    if (current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

function scheduleNavigation() {
  if (framePending) return;
  framePending = true;
  window.requestAnimationFrame(updateNavigation);
}

window.addEventListener("scroll", scheduleNavigation, {passive: true});
window.addEventListener("resize", scheduleNavigation);
updateNavigation();


async function init() {
  const containers = [...document.querySelectorAll(".viz[data-spec]")];
  for (const container of containers) {
    const number = container.closest("article").id.slice(-2);
    const keys = (container.dataset.focus ?? "").split(" ").filter(Boolean);
    const chart = {number, keys, local: new Map(), task: Promise.resolve(), view: null};
    charts.set(number, chart);
    if (keys.length) createLocalControls(chart, container);
    setupInspection(chart, container);
  }

  document.querySelector(".hero-grid").addEventListener("click", openStoryEntry);

  for (const key of Object.keys(groups)) {
    try {
      syncChoices(key, await loadChoices(key));
    } catch (error) {
      groups[key].failed = true;
      document.querySelectorAll('[data-shared="' + key + '"] option').forEach(option => {
        option.textContent = "Data unavailable";
      });
      for (const chart of charts.values()) {
        if (chart.keys.includes(key)) refresh(chart);
      }
      reportControlError(error);
    }
  }
  async function render(container) {
    try {
      await renderChart(charts.get(container.closest("article").id.slice(-2)), container);
    } catch (error) {
      console.error(container.dataset.spec, error);
      showChartError(container, error);
    }
  }
  // Limit simultaneous Vega data loads on a small local HTTP server.
  const waiting = containers.values();
  async function renderNext() {
    for (const container of waiting) await render(container);
  }
  await Promise.all([renderNext(), renderNext(), renderNext()]);
  document.documentElement.dataset.chartsLoaded = String(containers.filter(el => el.dataset.rendered === "true").length);
  scheduleNavigation();
}

void init();

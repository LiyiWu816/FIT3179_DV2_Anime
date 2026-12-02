/* Run against a locally served copy. Playwright is a development tool only. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

const url = process.env.DV2_URL || "http://127.0.0.1:8000/";
const channel = process.argv[2] || "chrome";

async function verify(page) {
  const errors = [];
  const siteRoot = new URL(".", url);
  const resources = new Set();
  page.on("request", request => {
    const target = new URL(request.url());
    if (!["http:", "https:"].includes(target.protocol)) return;
    if (target.origin !== siteRoot.origin || !target.pathname.startsWith(siteRoot.pathname)) {
      errors.push("Resource outside the served project: " + target.href);
    }
    resources.add(target.href);
  });
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (["warning", "error"].includes(message.type())) errors.push(message.text());
  });
  page.on("requestfailed", request => errors.push(request.url()));
  page.on("response", response => {
    if (response.status() >= 400) errors.push(response.url());
  });

  // Exercise a story entry while its chart is still waiting for the specification.
  let releaseSpec;
  const delayed = new Promise(resolve => { releaseSpec = resolve; });
  await page.route("**/04_market_split.json", async route => {
    await delayed;
    await route.continue();
  });
  await page.goto(url, {waitUntil: "domcontentloaded"});
  await page.locator('[data-entry="2024"]').click();
  releaseSpec();
  await page.waitForFunction(() => document.documentElement.dataset.chartsLoaded === "16");
  const figure = id => page.locator("#chart-" + id);
  const waitSignal = (id, name, value) => page.waitForFunction(
    ([key, signal, expected]) => charts.get(key).view.signal(signal) === expected, [id, name, value]
  );
  await waitSignal("04", "marketYear", "2024");
  await figure("04").locator("select").selectOption("2025");
  await page.locator('[data-entry="2024"]').press("Enter");
  await waitSignal("04", "marketYear", "2024");
  await page.locator("#market-picker").selectOption("Japan");
  await page.locator("#reach-picker").selectOption("VNM");
  await figure("01").locator("[data-local=reach]").selectOption("BRA");
  await page.locator('a[href="#chart-01"][data-entry]').click();
  await waitSignal("01", "statistaMarket", "MYS");
  await waitSignal("02", "contractMarket", "MYS");
  assert.match(await figure("01").locator(".chart-selection").innerText(), /Malaysia[\s\S]*32%[\s\S]*19 percentage points below Japan[\s\S]*Smaller/);
  await figure("02").locator("[data-local=reach]").selectOption("IDN");
  await page.locator('a[href="#chart-02"][data-entry]').press("Enter");
  await waitSignal("02", "contractMarket", "MYS");
  assert.match(await figure("02").locator(".chart-selection").innerText(), /33 anime contracts reported for Malaysia/);
  assert.equal(await page.locator("#market-picker").inputValue(), "Japan");

  // Decorative base maps and the year guide repeat context supplied by named data marks.
  for (const [id, selector] of [["02", ".layer_0_marks"], ["03", ".layer_0_marks"], ["05", ".concat_0_layer_0_marks"]]) {
    assert.equal(await figure(id).locator(selector).first().getAttribute("aria-hidden"), "true");
  }
  const referenceList = figure("02").locator(".contract-list");
  assert.equal(await referenceList.locator("button, a, [tabindex], [aria-pressed], [role=button]").count(), 0);
  assert.deepEqual(await referenceList.locator("li").allTextContents(),
    ["Thailand 40", "Malaysia 33", "Singapore 33", "Philippines 30", "Vietnam 27", "Indonesia 23"]);
  const bubbles = await figure("03").locator(".layer_1_marks path").evaluateAll(nodes => nodes.map(node => {
    const {width,height} = node.getBBox();
    return [width*height, node.__data__.datum.merch];
  }));
  assert.equal(bubbles.length,10);
  const areaPerShare = bubbles[0][0]/bubbles[0][1];
  for (const [area, share] of bubbles) assert.ok(Math.abs(area/share/areaPerShare-1)<0.01, "Proportional symbol area");

  const links = figure("02").locator(".layer_1_marks path");
  const lineWidths = () => links.evaluateAll(nodes => nodes.map(node => Number(node.getAttribute("stroke-width"))));
  assert.deepEqual(await lineWidths(), [5, 4.125, 4.125, 3.75, 3.375, 2.875]);
  const singapore = figure("02").locator('.layer_2_marks path[aria-label*="Destination market: Singapore"]');
  await singapore.evaluate(node => node.scrollIntoView({block:"center"}));
  const target = await singapore.boundingBox();
  await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
  await waitSignal("02", "contractMarket", "SGP");
  assert.deepEqual(await figure("02").locator(".contract-list .is-selected").allTextContents(), ["Singapore 33"]);
  assert.match(await figure("02").locator("svg").textContent(), /Singapore · 33/);
  const vietnam = figure("02").locator('.layer_1_marks path[aria-label*="Destination market: Vietnam"]');
  const position = await vietnam.evaluate(node => {
    const point = node.getPointAtLength(node.getTotalLength() * 0.78).matrixTransform(node.getScreenCTM());
    return {x: point.x, y: point.y};
  });
  await page.mouse.click(position.x, position.y);
  await waitSignal("02", "contractMarket", "VNM");
  assert.deepEqual(await lineWidths(), [5, 4.125, 4.125, 3.75, 3.375, 2.875]);
  await page.locator("#reach-picker").selectOption("THA");
  await waitSignal("01", "statistaMarket", null);
  assert.match(await figure("01").locator(".chart-selection").innerText(), /Thailand is outside the Statista/);
  await waitSignal("02", "contractMarket", "VNM");
  await figure("02").getByRole("button", {name:"Reset to shared"}).click();
  await waitSignal("02", "contractMarket", "THA");
  await page.locator("#reach-picker").selectOption("JPN");
  await waitSignal("02", "contractMarket", null);
  assert.match(await figure("02").locator(".chart-selection").innerText(), /Japan is outside the six AJA/);

  await figure("03").locator("[data-local=market]").selectOption("Indonesia");
  await waitSignal("03", "focusMarket", "Indonesia");
  assert.match(await figure("03").locator(".chart-selection").innerText(), /Indonesia[\s\S]*23%[\s\S]*8 percentage points above Japan/);
  assert.equal(await figure("03").locator(".reading-banner").count(), 0);
  await figure("03").getByRole("button", {name:"Reset to shared"}).click();
  await figure("15").locator("[data-local=market]").selectOption("France");
  await figure("12").locator("[data-local=market]").selectOption("Indonesia");
  await page.locator("#market-picker").selectOption("Thailand");
  await waitSignal("12", "focusMarket", "Indonesia");
  await waitSignal("03", "focusMarket", "Thailand");
  await waitSignal("15", "focusMarket", "France");
  await figure("12").getByRole("button", {name:"Reset to shared"}).click();
  await waitSignal("12", "focusMarket", "Thailand");
  assert.match(await figure("12").locator(".chart-selection").innerText(), /59% at least weekly/);
  // Axis labels are replaced by data-backed text marks with pointer and keyboard alternatives.
  await figure("12").locator("text").filter({hasText:/^United States$/}).click();
  await waitSignal("12", "focusMarket", "United States");
  assert.match(await figure("12").locator(".chart-selection").innerText(), /24 percentage points/);
  const marks = (id, selector) => figure(id).locator(selector);
  const geometries = locator => locator.evaluateAll(nodes => nodes.map(node => node.getAttribute("d")));
  const tiles = marks("08", '.mark-rect path[aria-label*="Share of studio credits"]');
  const before = await geometries(tiles);
  const areas = await tiles.evaluateAll(nodes => nodes.map(node => {
    const {width,height} = node.getBBox();
    return [width * height, node.__data__.datum.credits];
  }));
  assert.equal(areas.length,24);
  const pixelsPerCredit = areas.reduce((sum,[area]) => sum+area,0) /
    areas.reduce((sum,[,credits]) => sum+credits,0);
  for (const [area, credits] of areas) {
    assert.ok(Math.abs(area / (pixelsPerCredit * credits) - 1) < 0.01, "Mosaic area per title credit");
  }

  const name = marks("08", ".role-mark text").filter({hasText:/^Madhouse$/});
  await name.click();
  await waitSignal("08", "focusStudio", "Madhouse");
  assert.equal(await name.evaluate(el => getComputedStyle(el).fontWeight), "700");
  assert.match(await figure("08").locator(".chart-selection").innerText(), /97 title credits/);
  const tile = tiles.first();
  await tile.evaluate(el => el.scrollIntoView({block:"center"}));
  const box = await tile.boundingBox();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5);
  await waitSignal("08", "focusStudio", "J.C.Staff");
  assert.deepEqual(await geometries(tiles), before);
  await page.locator("#studio-picker").selectOption("Kyoto Animation");
  await figure("08").getByRole("button", {name:"Reset to shared"}).click();
  await waitSignal("08", "focusStudio", null);
  assert.match(await figure("08").locator(".chart-selection").innerText(), /outside/);

  await page.locator("#year-picker").selectOption("2010");
  for (const id of ["05","06","07"]) await waitSignal(id,"focusYear",2010);
  await marks("07", ".role-mark text").filter({hasText:/^Comedy$/}).click();
  await waitSignal("07","genreFocus","Comedy");
  await waitSignal("07","focusYear",2010);
  assert.equal(await figure("07").locator("[data-local=year]").inputValue(),"");
  assert.deepEqual(await marks("06", ".role-mark text").allTextContents(), ["70","123.5","7.000","6.885"]);

  const arcs = marks("16", ".mark-arc path");
  const angles = await geometries(arcs);
  const response = figure("16").locator('[data-choice="Neutral"]');
  await response.press("Enter");
  await waitSignal("16","opinion","Neutral");
  assert.match(await figure("16").locator("output").innerText(),/23%/);
  assert.equal(await response.getAttribute("aria-pressed"), "true");
  const sliceLabel = marks("16", '.role-mark text[aria-label*="attitude: Dislike"]');
  await sliceLabel.evaluate(el => el.scrollIntoView({block:"center"}));
  const sliceBox = await sliceLabel.boundingBox();
  await page.touchscreen.tap(sliceBox.x + sliceBox.width / 2, sliceBox.y + sliceBox.height / 2);
  await waitSignal("16","opinion","Dislike");
  await figure("16").getByRole("button",{name:"Show overview"}).click();
  await waitSignal("16","opinion",null);
  assert.deepEqual(await geometries(arcs), angles);
  assert.ok((await marks("16",".role-mark text").allTextContents()).includes("63%"));

  // Hit the interior of every slice with a real pointer, independent of its text label.
  for (const arc of await arcs.all()) {
    await arc.evaluate(node => node.scrollIntoView({block:"center"}));
    const hit = await arc.evaluate(node => {
      const box = node.getBoundingClientRect();
      for (let y = box.top + 3; y < box.bottom; y += 5) {
        for (let x = box.left + 3; x < box.right; x += 5) {
          if (document.elementFromPoint(x,y) === node) return {x, y, answer:node.__data__.datum.attitude};
        }
      }
      throw Error("No pointer target inside slice");
    });
    await page.mouse.click(hit.x,hit.y);
    await waitSignal("16","opinion",hit.answer);
    assert.equal(await figure("16").locator('button[aria-pressed="true"]').getAttribute("data-choice"),hit.answer);
  }
  await figure("16").getByRole("button",{name:"Show overview"}).click();
  await waitSignal("16","opinion",null);
  assert.deepEqual(await geometries(arcs), angles);

  const totals = await verifyAllOptions(page);
  console.log("PASS", channel, totals.shared, "shared values,", totals.local, "local choices,", totals.pairs, "genre/year pairs");
  await verifyTooltips(page);
  console.log("PASS", channel, "all 16 tooltips");
  const technical = await page.request.get(new URL("DATA_AUDIT.md", url).href);
  assert.ok(technical.ok());
  assert.match(await technical.text(), /^# Data sources and derived values/);
  assert.equal(await page.locator('a[href*="DATA_AUDIT.md"], #technical-details, a[href="#technical-details"]').count(), 0);
  assert.ok(await page.locator("#sources .methods-intro").isVisible());
  const paragraphs = page.locator("#ai-acknowledgement p");
  assert.equal(await paragraphs.count(), 4);
  for (const paragraph of await paragraphs.all()) assert.ok(await paragraph.isVisible());
  await page.getByText("Visualisation Specifications (16)", {exact:true}).click();
  const specs = await page.locator(".spec-index a[href^='specs/']").evaluateAll(anchors => anchors.map(a => a.href));
  assert.equal(new Set(specs).size,16);
  for (const href of specs) {
    const response = await page.request.get(href);
    assert.ok(response.ok(), href);
    assert.match((await response.json()).$schema, /vega-lite/);
  }
  assert.ok(await page.locator("main img").evaluateAll(async images =>
    (await Promise.all(images.map(async img => { await img.decode(); return img.naturalWidth > 0; }))).every(Boolean)));

  for (const width of [1440,1366,1200,1024,768,390,320]) {
    await page.setViewportSize({width,height:850});
    await page.waitForTimeout(350);
    assert.equal(await page.locator(".viz svg").count(),16);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(await page.locator(".viz").evaluateAll(elements => elements.flatMap(el =>
      el.querySelector("svg").getBoundingClientRect().width > el.clientWidth + 1 ? [el.closest("article").id] : []
    )), []);
    assert.ok(await page.locator(".chart-source").evaluateAll(footers => footers.length === 16 &&
      footers.every(footer => Math.abs(footer.offsetWidth - footer.parentElement.querySelector(".chart-insights").offsetWidth) <= 1)));
    await page.locator('a[href="#chart-01"][data-entry]').click();
    assert.ok(await figure("01").evaluate(el => el.getBoundingClientRect().top >= document.querySelector("nav").offsetHeight-1));
    assert.ok(await page.locator(".chapter-nav a").evaluateAll(links =>
      links.every(link => {
        const box = link.getBoundingClientRect();
        return box.left >= -1 && box.right <= innerWidth + 1;
      })), "Navigation clips at " + width + " px");
    if ([1366, 320].includes(width)) await verifyToolbarLinks(page);
    await verifyMapLabels(page, width);
    console.log("PASS", channel, width, "px");
  }
  assert.deepEqual(errors, []);
  console.log("PASS story entries, local overrides, medians, geometry, touch, keyboard, linked navigation, sources and console;", resources.size, "local resource URLs");
}

async function verifyToolbarLinks(page) {
  const toolbars = page.locator(".interaction-toolbar");
  const snapshot = () => page.evaluate(() => ({
    documentStart: performance.timeOrigin,
    controls: [...document.querySelectorAll("[data-shared], [data-local]")].map(el => el.value),
    findings: [...document.querySelectorAll(".chart-selection")].map(el => el.textContent)
  }));
  const before = await snapshot();
  for (const toolbar of await toolbars.all()) {
    const expected = await toolbar.evaluate(el => [...el.querySelectorAll("[data-shared]")].flatMap(
      picker => Object.keys(groups[picker.dataset.shared].choices).sort().map(id => "#chart-" + id)));
    const links = toolbar.locator(".linked-charts a");
    assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a.hash)), expected);
    for (const link of await links.all()) {
      const target = await link.getAttribute("href");
      await link.focus();
      await link.press("Enter");
      await page.waitForFunction(id => location.hash === id, target);
      const top = await page.locator(target).evaluate(el => el.getBoundingClientRect().top);
      const navHeight = await page.locator(".chapter-nav").evaluate(el => el.getBoundingClientRect().height);
      assert.ok(top >= navHeight - 1 && top < 250, target + " heading is obscured or off screen: " + top);
    }
  }
  assert.deepEqual(await snapshot(), before, "Linked chart navigation changed reader selections");
}

// Drive native select change events for every valid option in the installed browser.
async function verifyAllOptions(page) {
  return page.evaluate(async () => {
    const totals = {shared: 0, local: 0, pairs: 0};
    const demand = (condition, message) => { if (!condition) throw Error(message); };
    const select = (el, value) => {
      el.value = value;
      el.dispatchEvent(new Event("change", {bubbles:true}));
    };
    const valueIn = (chart, key) => chart.view.signal(groups[key].signals?.[chart.number] ?? groups[key].signal);
    const expected = (key, value, records) => records.has(value) ? (key === "year" ? Number(value) : value) : null;
    function checkReading(chart, key, selected, records) {
      const content = chart.finding.textContent;
      demand(!/NaN|undefined/.test(content), "invalid annotation " + chart.number);
      if (chart.number === "02") {
        const active = [...document.querySelectorAll(".contract-list li.is-selected")].map(el => el.dataset.destination);
        demand(JSON.stringify(active) === JSON.stringify(selected ? [selected] : []), "Reference label out of sync");
      }
      if (!selected) {
        if (chart.keys.length === 1) demand(content === "", "stale finding " + chart.number);
        return;
      }
      const row = records.get(String(selected));
      const has = text => demand(content.includes(text), chart.number + " " + selected + " needs " + text + " in " + content);
      if (chart.number === "01" || chart.number === "03") {
        const viewing = chart.number === "01";
        const ref = viewing ? records.get(selected === "MYS" ? "JPN" : "MYS")
          : records.get(selected === "Japan" ? "United States" : "Japan");
        const field = viewing ? "watch_tv_stream" : "merch";
        const diff = row[field] - ref[field];
        has(row[field] + "%");
        has(diff === 0 ? "same reported share" : Math.abs(diff) + " percentage point" + (Math.abs(diff) === 1 ? "" : "s") + (diff > 0 ? " above" : " below"));
        has(ref.country);
        if (viewing && row.smaller_sample && ref.smaller_sample) has("Both markets had smaller samples");
      } else if (chart.number === "02") {
        has(row.contracts + " anime contracts");
        has("Ranked #" + (1 + [...records.values()].filter(r => r.contracts > row.contracts).length));
        const diff = row.contracts - records.get("MYS").contracts;
        if (row.contracts === 33) has("tied with " + (selected === "MYS" ? "Singapore" : "Malaysia"));
        else has(Math.abs(diff) + (diff > 0 ? " more" : " fewer") + " than Malaysia");
      } else if (chart.number === "09" || chart.number === "11") {
        const count = row.find(r => ["Output","Title count rank"].includes(r.metric));
        const rating = row.find(r => r !== count);
        for (const [prefix,r] of [["Title count",count],["mean rating",rating]]) {
          const tied = [...records.values()].flat().filter(other => other.metric === r.metric && other.rank === r.rank).length > 1;
          has(prefix + " #" + r.rank + (tied ? " (tied)" : ""));
        }
        const gap = count.rank - rating.rank;
        has(gap === 0 ? "same rank" : Math.abs(gap) + (Math.abs(gap) === 1 ? " place " : " places ") + (gap > 0 ? "higher" : "lower"));
      } else if (chart.number === "10") {
        has(row.average_score.toFixed(2) + "/10");
        has(row.total_anime === row.rated_anime ? "all of them" : row.rated_anime + " rated titles");
      } else if (chart.number === "12") {
        has((row.weekly-row.daily) + " percentage points"); has("less than daily");
      } else if (chart.number === "15") {
        has(row.merch + "% spent"); has(row.brand + "% liked"); has("separate question");
      }
    }
    for (const [key, group] of Object.entries(groups)) {
      const shared = [...document.querySelectorAll('[data-shared="' + key + '"]')];
      const entries = Object.entries(group.choices).map(([n, map]) => [charts.get(n), map]);
      for (const [chart] of entries) chart.controls.querySelector("button").click();
      for (const option of shared[0].options) {
        select(shared[0], option.value);
        for (const [chart, records] of entries) {
          await chart.task;
          demand(valueIn(chart,key) === expected(key, option.value, records), key + " shared " + option.value);
          checkReading(chart,key,expected(key, option.value, records),records);
          if (option.value && !records.has(option.value))
            demand(chart.status.textContent.includes("outside"), chart.number + " missing state");
        }
        demand(shared.every(el => el.value === option.value), "mirrored controls");
        totals.shared++;
      }
      for (const [chart, records] of entries) {
        const picker = chart.controls.querySelector('[data-local="' + key + '"]');
        const values = [...picker.options].map(option => option.value);
        const labels = [...picker.options].map(option => option.text);
        demand(new Set(labels).size === labels.length && labels[0] === "Follow shared selection", "duplicate entity labels");
        for (const value of values) {
          select(picker, value);
          await chart.task;
          const selected = value === ALL ? null : expected(key, value || group.shared, records);
          demand(valueIn(chart,key) === selected, chart.number + " " + key + " local " + value);
          checkReading(chart,key,selected,records);
          demand(value === "" || chart.local.has(key), chart.number + " local mode");
          if (value === ALL) demand(chart.status.textContent.includes("no " + group.label + " highlight"), "no highlight");
          totals.local++;
        }
        chart.controls.querySelector("button").click();
        await chart.task;
        demand(chart.local.size === 0 && picker.value === "", "reset scope " + chart.number);
      }
    }
    const heat = charts.get("07");
    const genres = heat.controls.querySelector("[data-local=genre]");
    const years = heat.controls.querySelector("[data-local=year]");
    for (const [genre, rows] of groups.genre.choices["07"]) {
      select(genres,genre);
      for (const row of rows) {
        select(years,String(row.year));
        await heat.task;
        demand(heat.status.textContent.includes(row.share_pct.toFixed(2) + "%"), "genre/year summary");
        const prior = rows.find(r => r.year === row.year - 1);
        const note = heat.finding.textContent;
        demand(note.includes(row.genre_titles + " of " + row.tracked_tv_titles), "annual denominator");
        if (!prior) demand(note.includes("first year"), "series start");
        else {
          const diff = (row.genre_titles / row.tracked_tv_titles - prior.genre_titles / prior.tracked_tv_titles) * 100;
          const magnitude = Math.round(Math.abs(diff)*10)/10;
          demand(note.includes(diff === 0 ? "same reported share" : magnitude ? magnitude + " percentage point" : "less than 0.1"), "genre percentage-point magnitude");
          if (diff) demand(note.includes((diff > 0 ? "above " : "below ") + prior.year), "genre comparison direction");
        }
        totals.pairs++;
      }
    }
    heat.controls.querySelector("button").click();
    for (const control of document.querySelectorAll("select:not([data-shared]):not([data-local])")) {
      if (!control.closest("article")) continue;
      const chart = charts.get(control.closest("article").id.slice(-2));
      for (const option of control.options) {
        select(control,option.value);
        await chart.task;
        demand(chart.view.signal(chart.inspection.signal) === (option.value || null), "independent selector");
      }
    }
    for (const [answer, button] of charts.get("16").inspection.choices) {
      if (!answer) continue;
      button.click();
      const opinion = charts.get("16");
      await opinion.task;
      const notes = {"Excited only if creators involved":"largest group", "Excited regardless":"one in four", Neutral:"neutral", Dislike:"smallest group"};
      const share = opinion.inspection.responses.get(answer) + "%";
      demand(opinion.inspection.output.textContent.includes(share) && opinion.inspection.output.textContent.includes(notes[answer]), "response interpretation");
      demand(document.querySelector("#chart-16 .layer_2_marks text").textContent === share, "selected donut centre");
      demand(opinion.view.signal("opinion") === answer && button.getAttribute("aria-pressed") === "true", "ring response");
    }
    charts.get("16").inspection.choices.get("").click();
    await charts.get("16").task;
    demand(/63% expressed excitement.*37%.*26%/.test(charts.get("16").inspection.output.textContent), "overview explanation");
    return totals;
  });
}

async function verifyMapLabels(page, width) {
  const errors = await page.evaluate(async () => {
    const picker = document.getElementById("reach-picker");
    const initial = picker.value;
    const issues = [];
    const choose = value => {
      picker.value = value;
      picker.dispatchEvent(new Event("change", {bubbles:true}));
    };
    for (const option of picker.options) {
      choose(option.value);
      for (const number of ["01","02"]) {
        await charts.get(number).task;
        const svg = document.querySelector("#chart-" + number + " svg");
        const extent = svg.getBoundingClientRect();
        const marks = [...svg.querySelectorAll(".role-mark text")].map(el => [el.textContent, el.getBoundingClientRect()]);
        for (const [i,[label, box]] of marks.entries()) {
          if (box.left < extent.left - 1 || box.right > extent.right + 1 ||
              box.top < extent.top - 1 || box.bottom > extent.bottom + 1) issues.push(label + " clipping");
          for (const [next, other] of marks.slice(i+1)) {
            const x = Math.min(box.right,other.right) - Math.max(box.left,other.left);
            const y = Math.min(box.bottom,other.bottom) - Math.max(box.top,other.top);
            if (x > 1 && y > 1) issues.push(label + " overlaps " + next);
          }
        }
      }
    }
    choose(initial);
    return issues;
  });
  assert.deepEqual(errors, [], "Map labels at " + width + " px");
}

async function verifyTooltips(page) {
  const probes = [
    ['.layer_3_marks text[aria-label*="Country: Japan"]', /51/],
    ['.layer_2_marks path[aria-label*="Destination market: Thailand"]', /40/],
    ['.layer_1_marks path[aria-label*="Survey market: United States"]', /40/],
    ['.layer_1_marks text', /1.6705/],
    ['.concat_0_layer_3_marks text', /163/],
    ['.concat_0_layer_1_marks path[aria-label*="Calendar year: 2013"]', /2013/],
    ['.layer_0_marks path[aria-label*="Year: 2010; Genre: Comedy"]', /2010/],
    ['.layer_2_marks text', /67/],
    ['.layer_1_marks path[aria-label*="Studio: Studio Deen"]', /Studio Deen/],
    ['.layer_0_marks path[aria-label*="Studio: Kyoto Animation"]', /7.87/],
    ['.layer_1_marks text[aria-label*="Genre: Comedy"]', /Comedy/],
    ['.layer_3_marks path[aria-label*="Survey market: United States"]', /36/],
    ['.marks path[aria-label*="frequency: Daily"]', /7/],
    ['.layer_1_marks path', /39/],
    ['.layer_2_marks text[aria-label*="Survey market: Thailand"]', /60/],
    ['.layer_1_marks text[aria-label*="attitude: Dislike"]', /14/]
  ];
  for (const [index, [selector, value]] of probes.entries()) {
    const number = String(index+1).padStart(2,"0");
    const mark = page.locator("#chart-" + number + " .viz svg " + selector).first();
    await mark.evaluate(el => el.scrollIntoView({block:"center"}));
    const box = await mark.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const tip = page.locator("#vg-tooltip-element.visible");
    await tip.waitFor({timeout:2000}).catch(() => { throw Error("No tooltip in chart " + number); });
    assert.match(await tip.innerText(), value, "Chart " + number + " tooltip");
  }
}

(async () => {
  const browser = await chromium.launch({channel, headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:850},hasTouch:true,reducedMotion:"reduce"});
    page.setDefaultTimeout(6000);
    await verify(page);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});

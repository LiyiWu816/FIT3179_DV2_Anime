"""Validate the delivered DV2 files and reproduce derived values with the Python standard library."""
from collections import Counter, defaultdict
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path
from statistics import mean, median
import argparse
import csv
import hashlib
import json
import re
from math import isclose

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--title-records", type=Path, help="Run full reproduction with the private archived CSV")
args = parser.parse_args()
private_name = "mal_title_fields_2006_2025.csv"
assert not (DATA / "provenance" / private_name).exists(), "The public package contains the private title archive"

def csv_rows(name):
    with (DATA / name).open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        assert reader.fieldnames and len(set(reader.fieldnames)) == len(reader.fieldnames), name
        rows = list(reader)
        assert rows and all(None not in row and None not in row.values() for row in rows), name
        return rows

def json_data(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))

def spec_urls(node):
    if isinstance(node, list):
        for member in node:
            yield from spec_urls(member)
    elif isinstance(node, dict):
        if isinstance(node.get("data"), dict) and "url" in node["data"]:
            yield node["data"]["url"]
        for member in node.values():
            yield from spec_urls(member)

class PageAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.specs = []
        self.links = []
        self.charts = []
        self.spec_index_links = []
        self.in_spec_index = False

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "details" and "spec-index" in attrs.get("class", "").split():
            assert not self.in_spec_index
            self.in_spec_index = True
        if self.in_spec_index and tag == "a":
            self.spec_index_links.append(attrs["href"])
        if "id" in attrs:
            self.ids.append(attrs["id"])
        if tag == "article" and "data-chart-order" in attrs:
            self.charts.append(attrs["id"])
        if "data-spec" in attrs:
            self.specs.append(attrs["data-spec"])
        for key in ("src", "href"):
            if key in attrs:
                self.links.append(attrs[key])

    def handle_endtag(self, tag):
        if tag == "details":
            self.in_spec_index = False

page = PageAssets()
page.feed((ROOT / "index.html").read_text(encoding="utf-8"))
assert len(set(page.ids)) == len(page.ids)
assert page.charts == [f"chart-{i:02}" for i in range(1,17)]
assert len(set(page.specs)) == 16
assert page.spec_index_links == page.specs
assert [link for link in page.links if link.startswith("specs/")] == page.specs
css = (ROOT / "style.css").read_text(encoding="utf-8")
for url in re.findall(r"url\(['\"]?([^)'\"]+)", css):
    if not url.startswith(("https:", "http:", "data:")):
        assert (ROOT / url).is_file(), url
assert sorted(page.specs) == sorted(f"specs/{p.name}" for p in (ROOT/"specs").glob("*.json"))
for link in page.links:
    if link.startswith("#"):
        assert link[1:] in page.ids, link
    elif not link.startswith(("http:", "https:", "data:")):
        assert (ROOT / link).is_file(), link
for link in page.specs:
    assert link in page.links
    spec = json.loads((ROOT / link).read_text(encoding="utf-8"))
    assert spec["$schema"].endswith("vega-lite/v5.json"), link
    for url in spec_urls(spec):
        assert (ROOT / url).is_file(), url
for file in DATA.rglob("*.csv"):
    csv_rows(file.relative_to(DATA))
for suffix in ("*.json","*.geojson"):
    for file in DATA.rglob(suffix):
        json_data(file.relative_to(DATA))
print("PASS · HTML chart IDs, local attributes, 16 linked readable v5 specs, all CSV, JSON and GeoJSON syntax")

statista = {r["iso"]:(int(r["watch_tv_stream"]), int(r["smaller_sample"])) for r in csv_rows("statista_country_2025.csv")}
assert statista == dict(zip(
    ["JPN","VNM","BRA","PHL","MYS","IDN","MEX","KOR","CHN","USA","DEU","FRA","CAN","GBR"],
    [(51,0),(45,1),(36,0),(35,1),(32,1),(32,1),(31,0),(28,0),(27,0),(26,0),(20,0),(19,0),(19,0),(17,0)]
))
world = json_data("world_watch.geojson")["features"]
known = [f["properties"] for f in world if f["properties"]["watch_tv_stream"] is not None]
assert len(world)==176 and len(known)==14
assert statista == {p["iso_a3"]:(p["watch_tv_stream"],p["smaller_sample"]) for p in known}
assert all(f["geometry"]["type"] in ("Polygon","MultiPolygon") for f in world)

locations = {r["reference_city"]:[float(r["longitude"]),float(r["latitude"])] for r in csv_rows("provenance/natural_earth_anchors.csv")}
contracts = {r["iso"]:r for r in csv_rows("aja_contracts_2024.csv")}
assert {key:int(r["contracts"]) for key,r in contracts.items()} == {"THA":40,"MYS":33,"SGP":33,"PHL":30,"VNM":27,"IDN":23}
flows = json_data("aja_contract_flows.geojson")["features"]
assert len(flows)==len(contracts)==6
for route in flows:
    p = route["properties"]
    r = contracts[p["iso"]]
    assert p["destination"] == r["destination"]
    assert p["contracts"] == int(r["contracts"]) and p["year"] == int(r["year"]) == 2024
    assert p["destination"] == r["destination"] and p["anchor"] == r["anchor"]
    assert route["geometry"] == {"type":"LineString","coordinates":[locations["Tokyo"],locations[r["anchor"]]]}
assert all(-180 <= lon <= 180 and -90 <= lat <= 90 for lon,lat in locations.values())

aja = {(int(r["year"]),r["market"]):(Decimal(r["trillion_jpy"]),r["status"]) for r in csv_rows("aja_market_2024_2025.csv")}
assert aja == {(2024,"Japan"):(Decimal("1.6705"),"Published"),(2024,"Overseas"):(Decimal("2.1702"),"Published"),
               (2025,"Japan"):(Decimal("1.9065"),"Preliminary"),(2025,"Overseas"):(Decimal("2.5426"),"Preliminary")}
for year,total,share in [(2024,"3.8407","56.5"),(2025,"4.4491","57.1")]:
    value = aja[(year,"Japan")][0]+aja[(year,"Overseas")][0]
    assert value == Decimal(total)
    assert round(100*aja[(year,"Overseas")][0]/value,1) == Decimal(share)
print("PASS · 14 Statista values and join, 6 AJA contract values and real map anchors, both AJA totals and shares")

markets = csv_rows("dentsu_country_2025.csv")
fields = ("weekly","daily","merch","brand","sample_n")
observed = {r["country"]:tuple(int(r[f]) for f in fields) for r in markets}
assert observed == {
    "United States":(36,12,40,57,1000),"France":(24,4,27,30,700),"Italy":(24,4,23,36,700),
    "Poland":(18,3,17,28,700),"Spain":(20,5,25,39,700),"United Kingdom":(21,4,31,42,2000),
    "China":(40,4,32,54,700),"Indonesia":(56,14,23,44,700),"Japan":(40,7,15,24,700),"Thailand":(59,22,31,60,700)
}
assert len(markets)==len(observed)==10 and sum(r[4] for r in observed.values())==8600
dumbbells = json_data("weekly_dumbbell.json")
brands = json_data("merch_brand_slope.json")
for group, metric, name, index in [(dumbbells,"Daily","share",1),(dumbbells,"At least weekly","share",0),
                                  (brands,"Spent over $200","percent",2),(brands,"More positive toward brands","percent",3)]:
    assert {r["country"]:r[name] for r in group if r["metric"]==metric} == {key:value[index] for key,value in observed.items()}
assert len(dumbbells)==len(brands)==20
for r in dumbbells:
    assert (r["weekly"],r["daily"])==observed[r["country"]][:2]
assert all(daily <= weekly for weekly,daily,_,_,_ in observed.values())
assert all([float(r["longitude"]),float(r["latitude"])]==locations[r["reference_city"]] for r in markets)

frequencies = {r["frequency"]:int(r["percent"]) for r in csv_rows("dentsu_frequency.csv")}
assert list(frequencies.values())==[7,24,17,16,36]
waffle = json_data("waffle.json")
assert len(waffle)==100 and {(r["row"],r["column"]) for r in waffle}=={(y,x) for y in range(10) for x in range(10)}
assert Counter(r["frequency"] for r in waffle)==frequencies
assert all(r["percent"]==frequencies[r["frequency"]] for r in waffle)
assert [int(r["percent"]) for r in csv_rows("dentsu_reasons.csv")]==[39,36,32,30,30,27,21,11]
assert [int(r["share"]) for r in csv_rows("liveaction.csv")]==[37,26,23,14]
print("PASS · dentsu full market transcriptions, samples, long-form pairs, 100-cell waffle and viewer survey values")

annual = {int(r["year"]):r for r in csv_rows("mal_yearly_2006_2025.csv")}
assert set(annual) == set(range(2006, 2026))
assert sum(int(row["total_anime"]) for row in annual.values()) == 3777
assert [(median(int(annual[y]["unique_studios"]) for y in range(a,b)),
         median(float(annual[y]["average_score"]) for y in range(a,b))) for a,b in [(2006,2016),(2016,2026)]]==[(70.0,7.0),(123.5,6.885)]
changes = {r["year"]:r["difference"] for r in json_data("mal_yearly_changes.csv.json")}
assert changes == {
    y: int(annual[y]["total_anime"]) - int(annual[y-1]["total_anime"])
    for y in range(2007, 2026)
}

trends=csv_rows("mal_genres_by_year_2006_2025.csv")
genre_years={(int(r["year"]),r["genre"]) for r in trends}
assert len(trends)==len(genre_years)==200
assert len({g for _,g in genre_years})==10
for row in trends:
    denominator = int(annual[int(row["year"])]["total_anime"])
    count = int(row["genre_titles"])
    assert int(row["tracked_tv_titles"]) == denominator and 0 <= count <= denominator
    assert float(row["share_pct"]) == round(100 * count / denominator, 2)

for name,rows,label,limit in [
    ("studio_ranks.json",csv_rows("mal_studios.csv"),"studio",12),
    ("genre_ranks.json",csv_rows("mal_genres.csv"),"genre",14)
]:
    selected={r[label]:r for r in rows[:limit]}
    ranks = json_data(name)
    assert len({(r[label],r["metric"]) for r in ranks})==len(ranks)==2*limit
    for r in ranks:
        field="total_anime" if r["metric"] in ("Title count rank","Output") else "average_score"
        value=float(selected[r[label]][field])
        assert r["rank"]==1+sum(float(row[field])>value for row in selected.values())
        if label == "studio":
            for k in ("total_anime","average_score","rated_anime"):
                assert r[k]==float(selected[r[label]][k])
        else:
            assert r["raw_value"]==value
mosaic = json.loads((ROOT / page.specs[7]).read_text(encoding="utf-8"))
assert mosaic["data"]["url"] == "data/studio_period_credits.csv"
# The total expression uses addition, so Vega must receive numbers, not CSV strings.
assert all(mosaic["data"]["format"]["parse"][k] == "number" for k in ("early", "late"))
periods = csv_rows("studio_period_credits.csv")
studio_summary = {r["studio"]: r for r in csv_rows("mal_studios.csv")}
assert len(periods) == 12 and {r["studio"] for r in periods} == set(list(studio_summary)[:12])
for row in periods:
    assert int(row["early"]) + int(row["late"]) == int(studio_summary[row["studio"]]["total_anime"])
assert max(float(r["share_pct"]) for r in trends) <= 55
assert page.links.count("#sources") == 1
assert observed["Thailand"][0] - observed["Thailand"][1] == 37

# Historical V5 layout data is also retained and verified.
rectangles=json_data("studio_treemap.json")
assert len(rectangles)==12
total=sum(r["total_anime"] for r in rectangles)
for r in rectangles:
    studio = studio_summary[r["studio"]]
    assert r["total_anime"] == int(studio["total_anime"]) and r["average_score"] == float(studio["average_score"])
    assert 0<=r["x"]<r["x2"]<=800 and 0<=r["y"]<r["y2"]<=300
    actual=(r["x2"]-r["x"])*(r["y2"]-r["y"])/(800*300)
    assert isclose(actual,r["total_anime"]/total,abs_tol=1e-5)
for i,one in enumerate(rectangles):
    for two in rectangles[i+1:]:
        assert min(one["x2"],two["x2"]) <= max(one["x"],two["x"]) or min(one["y2"],two["y2"]) <= max(one["y"],two["y"])
print("PASS · Public catalogue tables, annual differences, genre shares, ranks and mosaic totals")

if args.title_records is not None:
    archive = args.title_records.resolve(strict=True)
    assert not archive.is_relative_to(ROOT), "Supply the archived CSV from outside the public package"
    assert hashlib.sha256(archive.read_bytes()).hexdigest() == "76ea31df1764445013553fb712a37737ac4bd3f1b6697aebb64fd75d6f5d8921", "Private archive digest mismatch"
    titles = csv_rows(archive)
    assert len(titles)==len({r["mal_id"] for r in titles})==3777 and {r["type"] for r in titles}=={"TV"}
    assert Counter(r["is_japanese"] for r in titles)=={"True":3632,"False":145}
    by_year,by_genre,by_studio=defaultdict(list),defaultdict(list),defaultdict(list)
    for title in titles:
        by_year[int(title["year"])].append(title)
        for field, group in [("genres",by_genre),("studios",by_studio)]:
            for tag in filter(None,title[field].split("|")):
                group[tag].append(title)

    def rated(group):
        return [float(row["score"]) for row in group if row["score"] and float(row["score"])>0]

    assert set(annual)==set(by_year)==set(range(2006,2026))
    for year,r in annual.items():
        subset=by_year[year]
        scores=rated(subset)
        assert int(r["total_anime"])==len(subset) and int(r["rated_anime"])==len(scores)
        assert float(r["average_score"])==round(mean(scores),2)
        for kind in ("genres","studios"):
            assert int(r["unique_"+kind])==len({tag for row in subset for tag in row[kind].split("|") if tag})
    assert changes=={year:len(by_year[year])-len(by_year[year-1]) for year in range(2007,2026)}
    for r in trends:
        year,genre=int(r["year"]),r["genre"]
        count=sum(genre in row["genres"].split("|") for row in by_year[year])
        assert int(r["genre_titles"])==count and int(r["tracked_tv_titles"])==len(by_year[year])
        assert float(r["share_pct"])==round(100*count/len(by_year[year]),2)

    for rows, label, groups in [(csv_rows("mal_studios.csv"), "studio", by_studio),
                                (csv_rows("mal_genres.csv"), "genre", by_genre)]:
        for row in rows:
            subset=groups[row[label]]
            scores=rated(subset)
            assert int(row["total_anime"])==len(subset) and int(row["rated_anime"])==len(scores)
            assert float(row["average_score"])==round(mean(scores),2)
    ranked_studios = sorted(by_studio, key=lambda name: -len(by_studio[name]))[:12]
    assert len(periods) == 12 and {r["studio"] for r in periods} == set(ranked_studios)
    for row in periods:
        credits = by_studio[row["studio"]]
        early = sum(int(title["year"]) <= 2015 for title in credits)
        assert (int(row["early"]), int(row["late"])) == (early, len(credits) - early)
    for r in rectangles:
        full=by_studio[r["studio"]]
        assert r["total_anime"]==len(full) and r["average_score"]==round(mean(rated(full)),2)
    assert sum(not r["genres"] for r in titles) == 110
    print("PASS · Full local reproduction from 3,777 archived title IDs")
else:
    print("Public-package mode. Individual title records were not checked. Use --title-records for full reproduction.")
print("Browser rendering and interactions are tested separately.")


# Check the figures readers actually see in the story against the numeric inputs.
html = (ROOT / "index.html").read_text(encoding="utf-8")
assert html.count('<footer class="chart-source">') == 16
entries = re.findall(r'<a class="story-entry" href="#chart-(\d{2})" data-entry="(\w+)"([^>]*)>(.*?)</a>', html, re.S)
assert [(chart, value) for chart, value, _, _ in entries] == [("01", "MYS"), ("02", "MYS"), ("04", "2024")]
assert all('data-entry-group="reach"' in mode for _, _, mode, _ in entries[:2])
assert statista["MYS"][0] == 32 and 'metric-number">32<span>%</span>' in entries[0][3]
assert int(contracts["MYS"]["contracts"]) == 33 and 'metric-number">33</span>' in entries[1][3]
assert 'metric-number">¥3.84<span>T</span>' in entries[2][3] and observed["Thailand"][0] == 59
assert set(contracts) & set(statista) == {"MYS", "VNM", "PHL", "IDN"}
assert set(contracts) - set(statista) == {"THA", "SGP"}
assert len(set(contracts) | set(statista)) == 16
assert all(f'data-focus="reach" data-spec="specs/{number}_' in html for number in ("01", "02"))
assert 'data-shared="reach"' in html and 'data-shared="market"' in html
assert all("DATA_AUDIT.md" not in link and link != "#technical-details" for link in page.links)
assert 'id="technical-details"' not in html and ".technical-details" not in css
assert 'class="methods-intro"' in html and "Equal values share a place" in html
assert Path("DATA_AUDIT.md").read_text(encoding="utf-8").startswith("# Data sources and derived values")
flow_spec = json.loads(Path("specs/02_aja_contract_flow.json").read_text(encoding="utf-8"))
line = flow_spec["layer"][1]
assert line["mark"]["type"] == "geoshape" and line["data"]["url"] == "data/aja_contract_flows.geojson"
assert line["encoding"]["strokeWidth"]["field"] == "properties.contracts"
assert line["encoding"]["strokeWidth"]["scale"] == {"domain":[0,40], "range":[0,5], "nice":False}
assert "condition" not in line["encoding"]["strokeWidth"]
assert flow_spec["params"] == [{"name":"contractMarket", "value":"MYS"}]
assert round(sum(aja[(2024, k)][0] for k in ("Japan","Overseas")), 2) == Decimal("3.84")
shares = {r["attitude"]:int(r["share"]) for r in csv_rows("liveaction.csv")}
assert sum(shares.values()) == 100 and sum(v for k,v in shares.items() if k.startswith("Excited")) == 63
for attitude, value in shares.items():
    assert re.search(r'data-choice="' + re.escape(attitude) + r'"[^>]*>.*?<b>' + str(value) + r'%</b>', html)
assert changes[2019] == min(changes.values()) == -53
assert [(int(r["year"]),int(r["genre_titles"]),int(r["tracked_tv_titles"])) for r in trends
        if r["genre"]=="Fantasy" and r["year"] in ("2006","2025")]==[(2006,29,163),(2025,84,254)]
assert "29 of 163 titles in 2006 and 84 of 254 in 2025" in html
assert {r["metric"]:r["rank"] for r in json_data("genre_ranks.json") if r["genre"]=="Comedy"} == {
    "Title count rank":1, "Average rating rank":12}
assert "first by title count and twelfth by mean rating" in html
assert max(shares,key=shares.get)=="Excited only if creators involved" and min(shares,key=shares.get)=="Dislike"
assert sum(int(row["early"]) for row in periods if row["studio"] == "Madhouse") == 66
assert sum(int(row["late"]) for row in periods if row["studio"] == "LIDENFILMS") == 60
print("PASS · Story entries, source coverage, contract line width, public methodology and repository audit, adaptation shares and fixed findings")

# The digest fixes the approved wording independently of either published copy.
class Acknowledgement(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = False
        self.current = None
        self.paragraphs = []

    def handle_starttag(self, tag, attrs):
        if tag == "section" and dict(attrs).get("id") == "ai-acknowledgement":
            self.active = True
        if self.active and tag == "p":
            self.current = []

    def handle_data(self, data):
        if self.current is not None:
            self.current.append(data)

    def handle_endtag(self, tag):
        if self.active and tag == "p":
            self.paragraphs.append(" ".join("".join(self.current).split()))
            self.current = None
        if tag == "section":
            self.active = False

statement = Acknowledgement()
statement.feed(html)
readme = (ROOT / "README.md").read_text(encoding="utf-8")
readme_section = re.search(r"^## AI acknowledgement\s*\n(.*?)(?=^## |\Z)", readme, re.M | re.S)
assert readme_section, "README acknowledgement missing"
paragraphs = [" ".join(p.split()) for p in re.split(r"\n\s*\n", readme_section[1].strip())]
assert statement.paragraphs == paragraphs and len(paragraphs) == 4
assert hashlib.sha256("\n\n".join(paragraphs).encode()).hexdigest() == "c0baac76ca51ea31b99371cfd7e84e597659f4d398cb7d3cf196c2c454738cda"
assert "implementation" not in paragraphs[1] and "implementation" in paragraphs[3]
removed = "The use of AI assistance is acknowledged " + "to ensure transparency."
assert removed not in " ".join((html + readme).split())
print("PASS · Both AI acknowledgements match the four approved paragraphs")

# Japanese lettering in the decorative chapter heading is the sole CJK exception
# in authored prose. Upstream data, third-party code and licences retain their text.
authored = [*ROOT.glob("*.md"), *ROOT.glob("*.py"), *ROOT.glob("*.cjs"),
            ROOT / "START_HERE.txt", ROOT / "story.js", ROOT / "index.html", ROOT / "style.css",
            DATA / "SOURCE_NOTES.json", *(ROOT / "specs").glob("*.json")]
for path in authored:
    body = path.read_text(encoding="utf-8")
    if path.name == "index.html":
        body = body.replace('aria-hidden="true" class="manga-decor">✦  '+chr(0x4e16)+chr(0x754c)+chr(0x3078)+'</div>', '')
    assert not re.search(r"[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\ufffd]", body), path.name
print("PASS · Authored text Unicode scan")

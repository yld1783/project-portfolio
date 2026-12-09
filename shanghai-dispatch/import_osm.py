"""Create an attributed, offline Yangpu map from an OSM 0.6 XML extract."""
from collections import defaultdict
from heapq import heappop, heappush
from pathlib import Path
from xml.etree import ElementTree
import json
import math
import sys

BOUNDS = (121.507, 31.290, 121.532, 31.304)
WIDTH = 860
HEIGHT = 560
CLASSES = {
    "motorway": "main", "trunk": "main", "primary": "main", "secondary": "main",
    "tertiary": "street", "residential": "street", "unclassified": "street",
    "living_street": "street", "cycleway": "local", "service": "local",
    "primary_link": "street", "secondary_link": "street", "tertiary_link": "street",
    "footway": "trail", "path": "trail", "pedestrian": "trail",
}
BIKEABLE = {"primary", "secondary", "tertiary", "residential", "unclassified", "living_street",
            "cycleway", "service", "primary_link", "secondary_link", "tertiary_link"}


def project(lon, lat):
    left, bottom, right, top = BOUNDS
    return [round((lon - left) * WIDTH / (right - left), 1),
            round((top - lat) * HEIGHT / (top - bottom), 1)]


def distance(a, b):
    return math.hypot((a[0]-b[0])*95_000, (a[1]-b[1])*111_000)


def shortest(edges, first, last):
    agenda = [(0, first)]
    cost = {first: 0}
    previous = {}
    while agenda:
        weight, node = heappop(agenda)
        if node == last:
            path = [last]
            while path[-1] != first:
                path.append(previous[path[-1]])
            return list(reversed(path)), weight
        if weight != cost[node]:
            continue
        for linked, step in edges[node]:
            new = weight + step
            if new < cost.get(linked, math.inf):
                cost[linked] = new
                previous[linked] = node
                heappush(agenda, (new, linked))
    raise ValueError("No connected demonstration route")


def convert(source, destination):
    root = ElementTree.parse(source).getroot()
    coords = {int(n.get("id")): (float(n.get("lon")), float(n.get("lat"))) for n in root.iterfind("node")}
    geometry = {i: project(*point) for i, point in coords.items()}
    road_graph = defaultdict(list)
    roads = []
    candidates = {}
    for way in root.iterfind("way"):
        tags = {t.get("k"): t.get("v") for t in way.iterfind("tag")}
        highway = tags.get("highway")
        if highway not in CLASSES:
            continue
        refs = [int(nd.get("ref")) for nd in way.iterfind("nd") if int(nd.get("ref")) in coords]
        if len(refs) < 2:
            continue
        points = [geometry[i] for i in refs]
        if not any(-52 < x < WIDTH+52 and -55 < y < HEIGHT+55 for x,y in points):
            continue
        name = tags.get("name:zh") or tags.get("name") or ""
        roads.append([CLASSES[highway], points])
        if name:
            for a, b in zip(points, points[1:]):
                length = math.dist(a, b)
                centre = ((a[0]+b[0])/2, (a[1]+b[1])/2)
                if 40 < centre[0] < 805 and 25 < centre[1] < 530:
                    if length > candidates.get(name, (0,))[0]:
                        candidates[name] = (length, *centre)
        if highway not in BIKEABLE or tags.get("bicycle") in {"no", "dismount"} or tags.get("access") in {"private", "no"}:
            continue
        direction = tags.get("oneway:bicycle", tags.get("oneway", "no"))
        for a,b in zip(refs, refs[1:]):
            cost = distance(coords[a], coords[b])
            if direction != "-1":
                road_graph[a].append((b,cost))
            if direction not in {"yes", "1", "true"}:
                road_graph[b].append((a,cost))
            road_graph.setdefault(a, [])
            road_graph.setdefault(b, [])
    first = min(road_graph, key=lambda i: distance(coords[i], (121.513,31.2984)))
    last = min(road_graph, key=lambda i: distance(coords[i], (121.5267,31.296)))
    path, metres = shortest(road_graph, first, last)
    labels = []
    for name, (length,x,y) in sorted(candidates.items(), key=lambda item: -item[1][0]):
        if length < 12 or any(math.hypot(x-ox, y-oy)<67 for _,ox,oy in labels):
            continue
        labels.append((name,round(x),round(y)))
        if len(labels) == 21:
            break
    result = {
        "license": "ODbL-1.0", "source": "https://www.openstreetmap.org/copyright",
        "bounds": BOUNDS, "width": WIDTH, "height": HEIGHT, "roads": roads, "labels": labels,
        "trip": [geometry[i] for i in path], "km": round(metres/1000,2),
    }
    destination.write_text(json.dumps(result, ensure_ascii=False, separators=(",",":")),encoding="utf-8")
    print(f"{len(roads)} mapped ways, {len(labels)} labels, demonstration route {result['km']} km")


if __name__ == "__main__":
    convert(Path(sys.argv[1]), Path(sys.argv[2]))

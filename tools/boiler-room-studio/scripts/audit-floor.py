"""Independent geometry check using NumPy and SciPy. Feed the JSON from audit-floor.mjs."""
import csv
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree


def edges(polygon):
    return zip(polygon, polygon[1:] + polygon[:1])


def distance(points, a, b):
    vec = np.asarray(b) - a
    norm = vec @ vec
    t = np.clip((points - a) @ vec / norm, 0, 1) if norm else 0
    return np.linalg.norm(points - (a + np.expand_dims(t, -1) * vec), axis=-1)


def polygon_mask(points, polygon):
    mask = np.zeros(len(points), dtype=bool)
    x, z = points.T
    for (ax, az), (bx, bz) in edges(polygon):
        if az != bz:
            mask ^= ((z > az) != (z > bz)) & (x < ax + (bx - ax) * (z - az) / (bz - az))
    return mask


def outer_edge(a, b, outline):
    points = np.asarray([a, b, np.mean([a, b], axis=0)])
    return (np.min([distance(points, np.asarray(u), np.asarray(v)) for u, v in edges(outline)], axis=0) < 1).all()


def domain(points, room, level):
    settings = room["heat"]
    half = settings["diameter"] / 2
    eligible = polygon_mask(points, room["outline"])
    for a, b in edges(room["outline"]):
        clearance = settings["outer" if outer_edge(a, b, level["outline"]) else "inner"] + half
        eligible &= distance(points, np.asarray(a), np.asarray(b)) >= clearance
    step = np.full(len(points), settings["step"], dtype=float)
    for zone in reversed(room["zones"]):
        poly = zone["outline"]
        if zone["type"] == "pitch":
            step[polygon_mask(points, poly)] = zone["step"]
        else:
            margin = zone["offset"] + half
            excluded = polygon_mask(points, poly)
            for a, b in edges(poly):
                excluded |= distance(points, np.asarray(a), np.asarray(b)) < margin
            eligible &= ~excluded
    for line in level["lines"]:
        if line["kind"] in ("column", "partition"):
            eligible &= distance(points, np.asarray(line["from"]), np.asarray(line["to"])) >= line["width"] / 2 + half
    return eligible, step


def track(circuit, room, collectors):
    s = circuit["settings"]
    radius = s["radius"]
    y = s["height"] + room.get("elevation", 0)
    collector = collectors.get(circuit.get("collector"))
    nodes = []

    def add(point, section, height=y):
        xyz = np.asarray([point[0], height, point[1]], dtype=float)
        if not nodes or np.linalg.norm(xyz - nodes[-1][0]) > .001:
            nodes.append((xyz, section))

    if collector:
        a = math.radians(collector["angle"])
        shift = (circuit["way"] - 1 - (collector["ways"] - 1) / 2) * collector["spacing"]
        center = np.asarray(collector["at"]) + shift * np.asarray([math.cos(a), math.sin(a)])
        transverse = collector["barGap"] / 2 * np.asarray([-math.sin(a), math.cos(a)])
        if collector.get("reversed"):
            transverse *= -1
        supply, return_ = center - transverse, center + transverse
        add(supply, "supply", collector["height"])
        add(supply, "supply")
        for xy in circuit.get("feed", []):
            add(xy, "supply")
    for i, xy in enumerate(circuit["points"]):
        add(xy, "supply" if i == 0 and collector else "body")
    if collector:
        for xy in circuit.get("back", []):
            add(xy, "return")
        add(return_, "return")
        add(return_, "return", collector.get("returnHeight", collector["height"]))

    fillets = {}
    for i in range(1, len(nodes) - 1):
        left, bend, right = [n[0] for n in nodes[i-1:i+2]]
        p, q = left - bend, right - bend
        p /= np.linalg.norm(p)
        q /= np.linalg.norm(q)
        cos = np.clip(p @ q, -1, 1)
        if cos < -.999999:
            continue
        assert cos < .999999, (circuit["name"], "reversal")
        theta = math.acos(cos)
        t = radius / math.tan(theta / 2)
        start, end = bend + p * t, bend + q * t
        mid = (p + q) / np.linalg.norm(p + q)
        center = bend + radius / math.sin(theta / 2) * mid
        vin, vout = (start - center) / radius, (end - center) / radius
        sweep = math.pi - theta
        direction = (vout - (vin @ vout) * vin) / math.sin(sweep)
        n = max(2, math.ceil(sweep * radius))
        samples = np.linspace(0, sweep, n + 1)
        arc = center + radius * (np.cos(samples)[:, None] * vin + np.sin(samples)[:, None] * direction)
        assert np.max(abs(np.linalg.norm(arc - center, axis=1) - radius)) < .001
        current, after = nodes[i][1], nodes[i+1][1]
        tag = after if current == "body" else current
        fillets[i] = (start, end, arc, tag)

    tagged = []
    for i in range(1, len(nodes)):
        a = fillets[i-1][1] if i-1 in fillets else nodes[i-1][0]
        b = fillets[i][0] if i in fillets else nodes[i][0]
        assert (b-a) @ (nodes[i][0]-nodes[i-1][0]) > -.03, (circuit["name"], "overlapping bends")
        n = max(1, math.ceil(np.linalg.norm(b-a)))
        tagged.append((np.linspace(a, b, n+1), nodes[i][1]))
        if i in fillets:
            tagged.append(fillets[i][2:])
    full = np.concatenate([arc for arc, _ in tagged])
    body = np.concatenate([p for p, section in tagged if section == "body"])[:, [0, 2]]
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(full, axis=0), axis=1))]
    # Search nearby points in 3D, while skipping points along the same short portion of the tube.
    d = s["diameter"]
    if len(full):
        tree = cKDTree(full)
        for i in range(0, len(full), 5):
            n = np.asarray(tree.query_ball_point(full[i], max(0, d-1.5)), dtype=int)
            assert not np.any(abs(along[n] - along[i]) > 1.75*d), (circuit["name"], "self intersection")
    sections = {tag: np.concatenate([p for p, section in tagged if section == tag])
                for tag in ("supply", "return") if any(t == tag for _, t in tagged)}
    return full, body, sections, float(along[-1])


def verify_crossings(segments, room, level, clear):
    """An independent signed-distance check of openings at pipe centre height."""
    lines = [(a, b, 0) for r in level["rooms"] for a, b in edges(r["outline"])]
    lines += [(l["from"], l["to"], l["width"]) for l in level["lines"] if l["kind"] == "partition"]
    for a, b, width in lines:
        a, b = np.asarray(a), np.asarray(b)
        near = segments[distance(segments, a, b) < clear + width / 2 - .05]
        if len(near) == 0:
            continue
        tangent = (b-a)/np.linalg.norm(b-a)
        valid = np.zeros(len(near), dtype=bool)
        for opening in level["passages"]:
            center = np.asarray(opening["at"])
            if opening["kind"] == "window" or distance(np.asarray([center]), a, b)[0] > max(18, level["wall"]*.4):
                continue
            valid |= abs((near-center) @ tangent) <= opening["width"]/2 - clear + .25
        assert valid.all(), (room["name"], "lead through unmarked wall", near[~valid][0].tolist())


def unprotected_seam(segments, level, clear):
    for joint in (l for l in level["lines"] if l["kind"] == "joint"):
        a, b = np.asarray(joint["from"]), np.asarray(joint["to"])
        near = segments[distance(segments, a, b) < clear - .05]
        if not len(near):
            continue
        tangent = (b-a)/np.linalg.norm(b-a)
        valid = np.zeros(len(near), dtype=bool)
        for p in level["passages"]:
            center = np.asarray(p["at"])
            if p["kind"] == "sleeve" and distance(center[None, :], a, b)[0] <= max(18, level["wall"]*.4):
                valid |= abs((near-center) @ tangent) <= p["width"]/2 - clear + .25
        if not valid.all():
            return True
    return False


def sweep(case, floor_curves):
    room, level = case["room"], case["level"]
    polygon = np.asarray(room["outline"])
    minx, minz = polygon.min(axis=0)
    maxx, maxz = polygon.max(axis=0)
    spacing = 10
    x, z = np.meshgrid(np.arange(minx+spacing/2, maxx, spacing), np.arange(minz+spacing/2, maxz, spacing))
    grid = np.column_stack([x.ravel(), z.ravel()])
    valid, pitch = domain(grid, room, level)
    samples = grid[valid]
    pitch = pitch[valid]
    distances = np.full(len(samples), np.inf)
    lengths = []
    all_curves = floor_curves.setdefault((case.get("version") or case["name"],level["id"]), [])
    collectors = {c["id"]: c for c in case["collectors"]}
    for circuit, app in zip(case["circuits"], case["lengths"]):
        solid, body, sections, length = track(circuit, room, collectors)
        body_inside, _ = domain(body, room, level)
        assert body_inside.all(), (circuit["name"], "wall or exclusion clearance")
        assert abs(length-app["length"]) < .8, (circuit["name"], length, app["length"])
        assert length <= app["cap"]+1e-6 and not app["blocking"]
        if case.get("version") in ("3.2", "3.3"):
            assert unprotected_seam(solid[:, [0, 2]], level, circuit["settings"]["diameter"]/2) == ("joint" in app["issueCodes"]), circuit["name"]
        angle = math.radians(circuit["settings"]["angle"])
        rot = np.asarray([[math.cos(angle), -math.sin(angle)], [math.sin(angle), math.cos(angle)]])
        dist, _ = cKDTree(body @ rot).query(samples @ rot, p=np.inf)
        distances = np.minimum(distances, dist)
        tree = cKDTree(solid)
        d = circuit["settings"]["diameter"]
        for tag, points in sections.items():
            verify_crossings(points[:, [0, 2]], room, level, d/2+circuit.get("jacket", 0))
            assert abs(float(np.linalg.norm(np.diff(points, axis=0), axis=1).sum())-app['feed' if tag=='supply' else 'back']) < .8
        cmin, cmax = solid.min(axis=0), solid.max(axis=0)
        for other, other_d, low, high in all_curves:
            clear=(d+other_d)/2-1.5
            if ((cmax+clear < low) | (high+clear < cmin)).any():
                continue
            sep, _ = tree.query(other[::5], distance_upper_bound=clear)
            assert not np.isfinite(sep).any(), (circuit["name"], "inter-loop collision")
        all_curves.append((solid, d, cmin, cmax))
        lengths.append([circuit["name"], int(d), app["body"]/1000, app["leads"]/1000, length/1000, app["cap"]/1000, circuit.get("way", "")])
    # The KD tree uses samples at ≤1 mm spacing. A 1 mm band accounts for that resolution
    # and the 0.23 mm geometric tolerance in the production interval sweep.
    missed = int(np.count_nonzero(distances > pitch/2 + 1))
    assert (missed == 0) == case["expected"], (case["name"], missed)
    return len(samples)*spacing**2/1e6, missed*spacing**2/1e6, lengths


def main(src, folder):
    folder = Path(folder)
    data = json.loads(Path(src).read_text())
    cases = data["tasks"]
    floor_curves, results = {}, []
    with (folder/"Покрытие.csv").open("w", encoding="utf-8-sig", newline="") as out, (
        folder/"Длины-контуров.csv"
    ).open("w", encoding="utf-8-sig", newline="") as dims:
        coverage, lines = csv.writer(out, delimiter=";"), csv.writer(dims, delimiter=";")
        coverage.writerow(["Сценарий", "Доступно по сечениям, м²", "Покрыто по сечениям, м²", "Без трубы, м²",
                           "Сетка 10 мм, доступно, м²", "Сетка 10 мм, без трубы, м²"])
        lines.writerow(["Сценарий", "Контур", "Ø, мм", "Труба в комнате, м", "Две подводки, м",
                        "Полная длина по хордам, м", "Лимит, м", "Пара коллектора"])
        for case in cases:
            area, missed, lengths = sweep(case, floor_curves)
            n = case["name"]
            coverage.writerow([n, *(f"{case[k]:.4f}" for k in ["usable", "covered", "uncovered"]), f"{area:.4f}", f"{missed:.4f}"])
            lines.writerows([n, q, d, f"{b:.4f}", f"{l:.4f}", f"{t:.4f}", f"{cap:.1f}", way] for q, d, b, l, t, cap, way in lengths)
            print(f"{n}: {area-missed:.4f}/{area:.4f} m², {len(lengths)} пути")
            results.append(dict(case=n, version=case.get("version"), eligible=area, covered=area-missed,
                                engine_eligible=case["usable"], engine_covered=case["covered"]))
    (folder/"Сравнение.json").write_text(json.dumps(dict(results=results, summaries=data["summaries"]),
                                                       indent=2, ensure_ascii=False)+"\n")


if __name__ == "__main__":
    main(*sys.argv[1:3])

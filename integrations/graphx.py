"""Stranger-linkage paths on the footprint graph.

Finds the shortest route from one of the user's accounts to something risky.
The shape matches the chains in ``ontology.exposure_chains`` (a list of steps).
"""

from __future__ import annotations

import re
from typing import Any, Dict, List

_CHAIN_KINDS = {"email_exposure", "location", "secret", "breach", "identity_link", "domain", "pattern_of_life"}


def _surface(node: Any) -> str:
    if node.type == "Identity":
        plat = str(node.props.get("platform") or "an account")
        handle = str(node.props.get("handle") or "")
        return f"{plat.capitalize()} @{handle}".strip()
    return re.sub(r"\s+@", " @", str(node.label))


def _paths_from(links: Dict[str, Dict[str, str]], start: str, hops: int = 3) -> Dict[str, List[str]]:
    """Shortest path from ``start`` to everything within ``hops`` links (breadth first)."""
    paths = {start: [start]}
    frontier = [start]
    for _ in range(hops):
        reached = []
        for node in frontier:
            for other in links.get(node, {}):
                if other not in paths:
                    paths[other] = paths[node] + [other]
                    reached.append(other)
        frontier = reached
    return paths


def linkage_paths(graph: Any, limit: int = 3) -> List[Dict[str, Any]]:
    links: Dict[str, Dict[str, str]] = {}
    for edge in graph.edges.values():
        if edge.rel in ("same_handle", "links_to"):
            links.setdefault(edge.src, {})[edge.dst] = edge.rel
            links.setdefault(edge.dst, {})[edge.src] = edge.rel
    risky: Dict[str, List[Any]] = {}
    for finding in graph.of_type("Finding"):
        if finding.props.get("kind") in _CHAIN_KINDS and finding.props.get("severity") in ("high", "medium"):
            for src in graph.inc(finding, "evidences"):
                if src.type in ("Surface", "Identity"):
                    risky.setdefault(src.id, []).append(finding)
    chains: List[Dict[str, Any]] = []
    seen = set()
    starts = [n.id for n in graph.nodes.values() if n.type in ("Identity", "Surface") and n.id in links]
    for start in starts:
        paths = _paths_from(links, start)
        for dest, findings in risky.items():
            path = paths.get(dest)
            if not path or start == dest:
                continue
            for finding in findings:
                key = (start, finding.id)
                if key in seen:
                    continue
                seen.add(key)
                steps = [_surface(graph.nodes[path[0]])]
                for i in range(len(path) - 1):
                    rel = links[path[i]][path[i + 1]]
                    nxt = _surface(graph.nodes[path[i + 1]])
                    steps.append(f"same username on {nxt}" if rel == "same_handle" else f"which links to {nxt}")
                steps.append(str(finding.props.get("title") or "").rstrip("."))
                chains.append({
                    "steps": steps,
                    "severity": finding.props.get("severity"),
                    "endsAt": finding.props.get("kind"),
                })
    chains.sort(key=lambda c: (0 if c.get("severity") == "high" else 1, len(c.get("steps") or [])))
    return chains[:limit]

"""Assemble the supplied 100-species handoff as private B1 input. No database or network access."""
import argparse
import csv
import hashlib
import json
import re
import tempfile
from pathlib import Path
from shutil import rmtree
from zipfile import ZipFile

PILOTS = {"gadda", "roding", "torsk"}
REPO = Path(__file__).resolve().parents[2]
MANIFEST = Path("register/art_och_bildmanifest_100.csv")
EDITABLE = {"names", "taxon", "aliases", "facts", "description", "distributionHabitat",
            "regions", "waterTypes", "sources"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def write_json(path, value):
    # Pin the on-disk bytes so that profile hashes agree on Windows and Unix.
    path.write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def assemble(source, masters, editorial, destination):
    source, destination = source.resolve(), destination.resolve()
    require(not destination.exists(), "Use a new private output directory.")
    for directory in (source, destination.parent, editorial.resolve().parent, masters.resolve().parent):
        require(not directory.is_relative_to(REPO),
                "Keep source packs, editorial input and output outside the application repository.")
    # Only paths from this manifest contract are accepted, including for the masters ZIP.
    with (source / MANIFEST).open(encoding="utf-8-sig", newline="") as stream:
        rows = list(csv.DictReader(stream))
    require(len(rows) == 100, "Expected 100 species.")
    for key in ("slug", "vetenskapligt_namn", "image_original", "image_original_sha256",
                "image_web_desktop_sha256", "image_web_mobile_sha256"):
        require(len({r[key].casefold() for r in rows}) == 100, "Duplicate " + key)
    changes = json.loads(editorial.read_text(encoding="utf-8"))
    require(set(changes) == {r["slug"] for r in rows} - PILOTS, "Expected edits for the 97 additional drafts.")
    require(sum(r["slug"].startswith("eu-") for r in rows) == 73,
            "Expected 73 distinct candidate slugs.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".compendium-", dir=destination.parent))
    try:
        (stage / "species").mkdir()
        (stage / "artwork").mkdir()
        validated = []
        with ZipFile(masters) as archive:
            require(archive.read(MANIFEST.as_posix()) == (source / MANIFEST).read_bytes(),
                    "The master archive and web delivery have different manifests.")
            expected_masters = {r["image_original"] for r in rows}
            actual = [n for n in archive.namelist() if n.startswith("approved_masters/") and not n.endswith("/")]
            require(len(actual) == 100 and set(actual) == expected_masters, "Master inventory mismatch.")
            for row in rows:
                slug, name = row["slug"], row["vetenskapligt_namn"]
                require(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug), "Invalid slug")
                require(row["visual_status"] == "matched_visual_approved" and row["publishing_authorized"] == "no",
                        "Unexpected approval state: " + slug)
                master = row["image_original"]
                require(master == "approved_masters/" + slug + (".webp" if slug in PILOTS else ".png"),
                        "Unexpected master path: " + slug)
                require(digest(archive.read(master)) == row["image_original_sha256"], "Master mismatch: " + slug)
                doc_file = "originala_profiler_100/" + slug + ".json"
                require(row["profile_json"] == doc_file, "Unexpected profile path: " + slug)
                raw = (source / doc_file).read_bytes()
                d = json.loads(raw)
                require((d["slug"], d["scientificName"], d["status"], d["review"]["facts"])
                        == (slug, name, "draft", None), "Unexpected profile identity or status: " + slug)
                if slug not in PILOTS:
                    edit = changes[slug]
                    require(edit["scientificName"] == name and edit["originalSha256"] == digest(raw),
                            "Editorial notes do not match this revision: " + slug)
                    require(set(edit["fields"]) <= EDITABLE, "Unsupported editorial field: " + slug)
                    d.update(edit["fields"])
                    top, bottom = edit["subjectBand"]
                    require(0 <= top < bottom <= 1, "Invalid subject band: " + slug)
                    d["image"] = {"desktop": slug + "-desktop", "mobile": slug + "-mobile",
                                  "focus": [0.5, (top + bottom) / 2], "subjectBand": [top, bottom]}
                    d["review"]["art"] = {"by": "Fiskekartan project owner", "date": "2026-12-01"}
                for variant in ("desktop", "mobile"):
                    rel = "web/" + variant + "/" + slug + ".webp"
                    require(row["image_web_" + variant] == rel, "Unexpected image path: " + slug)
                    checksum = row["image_web_" + variant + "_sha256"]
                    web_bytes = (source / rel).read_bytes()
                    require(digest(web_bytes) == checksum, "WebP mismatch: " + rel)
                    key = d["image"][variant]
                    filename = slug + "_" + variant + ".webp"
                    if slug in PILOTS:
                        asset = d["assets"][key]
                        require(asset["file"] == filename and asset["sha256"] == checksum, "Pilot mismatch: " + slug)
                    else:
                        d["assets"][key] = {
                            "status": "reviewed", "file": filename, "sha256": checksum,
                            "alt": "Underwater illustration of " + d["names"]["en"] + " (" + name + ").",
                            "credit": "Illustration supplied and visually approved by the Fiskekartan project team.",
                            "rights": "Project-approved for local editorial review. Confirm rights before public release."
                        }
                    (stage / "artwork" / filename).write_bytes(web_bytes)
                out = stage / "species" / (slug + ".json")
                if slug in PILOTS:
                    out.write_bytes(raw)
                else:
                    write_json(out, d)
                validated.append({"slug": slug, "scientificName": name, "profileSha256": digest(out.read_bytes()),
                                  "masterSha256": row["image_original_sha256"],
                                  "desktopSha256": row["image_web_desktop_sha256"],
                                  "mobileSha256": row["image_web_mobile_sha256"]})
        write_json(stage / "delivery-lock.json", validated)
        require(not destination.exists(), "Output directory appeared during preparation.")
        stage.rename(destination)
    finally:
        if stage.exists():
            rmtree(stage)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for flag in ("source", "masters", "editorial", "output"):
        cli.add_argument("--" + flag, type=Path, required=True)
    args = cli.parse_args()
    assemble(args.source, args.masters, args.editorial, args.output)
    print("Verified 100 masters and 200 WebP files. Private draft catalogue ready at", args.output)

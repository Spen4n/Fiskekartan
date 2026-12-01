"""Offline handoff tests. Tiny synthetic byte strings stand in for opaque image files.
The B1/Chromium suites decode the actual 200 WebP files separately.
"""
import csv
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("prepare_delivery", Path(__file__).resolve().parents[1] / "prepare_delivery.py")
delivery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(delivery)


class PrepareDeliveryTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.pack = self.root / "source"
        self.masters = self.root / "masters.zip"
        self.edits = self.root / "edits.json"
        self.output = self.root / "private"
        for folder in ["register", "web/desktop", "web/mobile", "originala_profiler_100"]:
            (self.pack / folder).mkdir(parents=True)
        slugs = sorted(delivery.PILOTS) + [f"seed-{i}" for i in range(24)] + [f"eu-{i}" for i in range(73)]
        rows, corrections = [], {}
        with ZipFile(self.masters, "w") as archive:
            for index, slug in enumerate(slugs):
                name = f"Test species {index}"
                pilot = slug in delivery.PILOTS
                master = "approved_masters/" + slug + (".webp" if pilot else ".png")
                master_data = ("master" + slug).encode()
                archive.writestr(master, master_data)
                profile_path = "originala_profiler_100/" + slug + ".json"
                row = dict(slug=slug, vetenskapligt_namn=name, image_original=master,
                           image_original_sha256=delivery.digest(master_data), profile_json=profile_path,
                           visual_status="matched_visual_approved", publishing_authorized="no")
                profile = dict(slug=slug, scientificName=name, status="draft", review={"facts": None},
                               names={"en": slug}, image={}, assets={})
                for variant in ["desktop", "mobile"]:
                    data = master_data if pilot and variant == "desktop" else (slug + variant).encode()
                    rel = "web/" + variant + "/" + slug + ".webp"
                    (self.pack / rel).write_bytes(data)
                    row["image_web_" + variant] = rel
                    checksum = delivery.digest(data)
                    row["image_web_" + variant + "_sha256"] = checksum
                    if pilot:
                        profile["image"][variant] = variant
                        profile["assets"][variant] = {"file": slug + "_" + variant + ".webp", "sha256": checksum}
                raw = json.dumps(profile).encode()
                (self.pack / profile_path).write_bytes(raw)
                if not pilot:
                    corrections[slug] = {"scientificName": name, "originalSha256": delivery.digest(raw),
                                         "fields": {}, "subjectBand": [0.2, 0.6]}
                rows.append(row)
            manifest = self.pack / delivery.MANIFEST
            with manifest.open("w", newline="", encoding="utf-8") as handle:
                writer = csv.DictWriter(handle, fieldnames=rows[0].keys())
                writer.writeheader()
                writer.writerows(rows)
            archive.write(manifest, delivery.MANIFEST.as_posix())
        delivery.write_json(self.edits, corrections)

    def prepare(self):
        delivery.assemble(self.pack, self.masters, self.edits, self.output)

    def test_complete_reproducible_set_and_unchanged_pilots(self):
        self.prepare()
        lock = json.loads((self.output / "delivery-lock.json").read_text())
        self.assertEqual(len(lock), 100)
        self.assertNotIn(b"\r", (self.output / "delivery-lock.json").read_bytes())
        self.assertNotIn(b"\r", (self.output / "species" / "seed-0.json").read_bytes())
        self.assertEqual(len(list((self.output / "artwork").iterdir())), 200)
        for slug in delivery.PILOTS:
            self.assertEqual((self.output / "species" / (slug + ".json")).read_bytes(),
                             (self.pack / "originala_profiler_100" / (slug + ".json")).read_bytes())
        with self.assertRaisesRegex(ValueError, "new private"):
            self.prepare()

    def test_tampered_asset_rolls_back_all_staging_and_allows_retry(self):
        asset = self.pack / "web/mobile/eu-72.webp"
        good = asset.read_bytes()
        asset.write_bytes(b"wrong fish")
        with self.assertRaisesRegex(ValueError, "WebP mismatch"):
            self.prepare()
        self.assertFalse(self.output.exists())
        self.assertFalse(list(self.root.glob(".compendium-*")))
        asset.write_bytes(good)
        self.prepare()

    def test_rejects_editorial_change_for_a_different_identity(self):
        changes = json.loads(self.edits.read_text())
        changes["eu-0"]["scientificName"] = "Wrong species"
        delivery.write_json(self.edits, changes)
        with self.assertRaisesRegex(ValueError, "Editorial notes"):
            self.prepare()
        self.assertFalse(self.output.exists())

    def test_rejects_master_mismatch_without_writing_the_catalogue(self):
        with ZipFile(self.masters) as old, ZipFile(self.root / "wrong.zip", "w") as changed:
            for f in old.namelist():
                changed.writestr(f, b"different master" if f.endswith("/eu-2.png") else old.read(f))
        self.masters = self.root / "wrong.zip"
        with self.assertRaisesRegex(ValueError, "Master mismatch"):
            self.prepare()
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()

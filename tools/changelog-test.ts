/**
 * Changelog, after-update banner and install-now-restart-later decisions.
 *
 *   npx tsx tools/changelog-test.ts
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  CHANGELOG,
  compareReleaseVersions,
  filterReleases,
  kindsIn,
  releaseFor,
  releasesUpTo,
  whatsNewBanner,
} from "../src/update/changelog.js";
import {
  clearPendingUpdate,
  loadPendingUpdate,
  parsePendingUpdate,
  pendingStillApplies,
  savePendingUpdate,
} from "../src/update/pending.js";
import { stagedArchiveIntact } from "../src/update/app-update.js";
import { sha256 } from "../src/catalog/manifest.js";

let failed = 0;
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) console.log(`  pass  ${label}`);
  else {
    failed++;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

// --- the changelog itself ---------------------------------------------------
check(
  "changelog is newest first",
  CHANGELOG.every(
    (entry, i) =>
      i === 0 ||
      compareReleaseVersions(CHANGELOG[i - 1].version, entry.version) > 0,
  ),
);
check(
  "versions are unique",
  new Set(CHANGELOG.map((entry) => entry.version)).size === CHANGELOG.length,
);
check(
  "every date is yyyy-mm-dd",
  CHANGELOG.every((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date)),
);
check(
  "every release has a title and changes",
  CHANGELOG.every((entry) => entry.title.trim() && entry.changes.length > 0),
);
check(
  "every change has a known kind and text",
  CHANGELOG.every((entry) =>
    entry.changes.every(
      (change) =>
        ["new", "improved", "fixed"].includes(change.kind) &&
        change.text.trim(),
    ),
  ),
);
check("1.4.0 is there", !!releaseFor("1.4.0"));

check(
  "releases after the running one are hidden",
  releasesUpTo("1.4.0").every(
    (entry) => compareReleaseVersions(entry.version, "1.4.0") <= 0,
  ),
);
check(
  "the running release is first",
  releasesUpTo("1.4.0")[0]?.version === "1.4.0",
);
check(
  "1.10.0 sorts after 1.9.0",
  compareReleaseVersions("1.10.0", "1.9.0") > 0,
);

const sample = [
  {
    version: "2.0.0",
    date: "2026-01-02",
    title: "b",
    changes: [{ kind: "fixed" as const, text: "x" }],
  },
  {
    version: "1.0.0",
    date: "2026-01-01",
    title: "a",
    changes: [
      { kind: "new" as const, text: "y" },
      { kind: "fixed" as const, text: "z" },
    ],
  },
];
check("All keeps everything", filterReleases(sample, "all").length === 2);
check(
  "New keeps only releases with something new",
  filterReleases(sample, "new")
    .map((e) => e.version)
    .join() === "1.0.0",
);
check(
  "a filter trims each release to its matches",
  filterReleases(sample, "fixed")[1]?.changes.length === 1,
);
check(
  "kinds come in New, Improved, Fixed order",
  kindsIn(sample[1]).join() === "new,fixed",
);

// --- after-update banner ----------------------------------------------------
check(
  "a fresh install records quietly",
  JSON.stringify(whatsNewBanner("1.4.1", "", null)) ===
    '{"show":false,"record":true}',
);
check(
  "first run after updating itself shows",
  whatsNewBanner("1.4.1", "", "1.4.1").show,
);
check(
  "an old rollback note to another version does not",
  !whatsNewBanner("1.4.1", "", "1.4.0").show,
);
check(
  "a newer version than the last seen shows",
  whatsNewBanner("1.4.2", "1.4.1", null).show,
);
check(
  "the same version does not show twice",
  !whatsNewBanner("1.4.1", "1.4.1", "1.4.1").show,
);
check(
  "going back a version does not show",
  !whatsNewBanner("1.4.0", "1.4.1", null).show,
);

// --- install now, restart later -----------------------------------------------
const hash = "a".repeat(64);
const good = {
  version: "1.4.2",
  from: "1.4.1",
  archivePath: "/tmp/x.zip",
  sha256: hash,
  at: "2026-12-10T00:00:00Z",
};
check("a pending note parses", parsePendingUpdate(good)?.version === "1.4.2");
check(
  "a version that is not a version is refused",
  parsePendingUpdate({ ...good, version: "1.4.2; rm -rf /" }) === null,
);
check(
  "a bad hash is refused",
  parsePendingUpdate({ ...good, sha256: "nope" }) === null,
);
check(
  "no archive path is refused",
  parsePendingUpdate({ ...good, archivePath: "" }) === null,
);
check(
  "applies on the version that staged it",
  pendingStillApplies(parsePendingUpdate(good), "1.4.1"),
);
check(
  "dropped after a manual reinstall of another version",
  !pendingStillApplies(parsePendingUpdate(good), "1.4.0"),
);
check(
  "dropped once already on the new version",
  !pendingStillApplies(parsePendingUpdate({ ...good, from: "1.4.2" }), "1.4.2"),
);
check(
  "nothing pending applies to nothing",
  !pendingStillApplies(null, "1.4.1"),
);

async function onDisk(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "vd-pending-"));
  try {
    await savePendingUpdate(dir, good);
    check(
      "a saved note loads back",
      (await loadPendingUpdate(dir))?.archivePath === "/tmp/x.zip",
    );
    await clearPendingUpdate(dir);
    check("a cleared note is gone", (await loadPendingUpdate(dir)) === null);
    writeFileSync(join(dir, "pending-update.json"), "{not json");
    check(
      "a damaged note reads as none",
      (await loadPendingUpdate(dir)) === null,
    );

    const archive = join(dir, "VenueDraft-1.4.2.zip");
    writeFileSync(archive, "the signed bytes");
    const signed = sha256("the signed bytes");
    check(
      "an untouched archive is intact",
      await stagedArchiveIntact({ archivePath: archive, sha256: signed }),
    );
    writeFileSync(archive, "something else");
    check(
      "a changed archive is not",
      !(await stagedArchiveIntact({ archivePath: archive, sha256: signed })),
    );
    check(
      "a missing archive is not",
      !(await stagedArchiveIntact({
        archivePath: join(dir, "gone.zip"),
        sha256: signed,
      })),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

void onDisk().then(() => {
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log("\nall changelog and restart-later checks passed");
});

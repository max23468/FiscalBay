import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { assertCandidateReports } from "./browser-evidence.mjs";

describe("evidenza browser della qualifica", () => {
  const report = (sha, rows, extra = {}) => ({
    sha,
    status: "passed",
    partial: false,
    dirty: false,
    baseURL: "locale",
    counts: { passed: rows.length, skipped: 0 },
    rows,
    ...extra,
  });

  it("accetta partizioni complete e coerenti su entrambi gli ambienti", () => {
    const sha = "a".repeat(40);
    const parts = [
      {
        kind: "source",
        shard: 1,
        report: report(sha, [{ id: "s1", status: "passed" }], { environment: "local" }),
      },
      {
        kind: "production",
        shard: 1,
        report: report(sha, [{ id: "p1", status: "passed" }], { environment: "production" }),
      },
    ];
    assert.doesNotThrow(() =>
      assertCandidateReports(parts, sha, { source: ["s1"], production: ["p1"] }),
    );
  });

  it("rifiuta un inventario incompleto", () => {
    const sha = "a".repeat(40);
    const parts = [
      { kind: "source", shard: 1, report: report(sha, [{ id: "s1", status: "passed" }]) },
      { kind: "production", shard: 1, report: report(sha, [{ id: "p1", status: "passed" }]) },
    ];
    assert.throws(() =>
      assertCandidateReports(parts, sha, { source: ["s1", "s2"], production: ["p1"] }),
    );
  });
});

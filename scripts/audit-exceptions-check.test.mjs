// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2024 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
    filterComposerAudit,
    filterPnpmAudit,
    parseExpiryUtcDate,
    runCli,
    validateExceptions,
} from "./audit-exceptions-check.mjs";

const TODAY = "2026-12-14";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("parseExpiryUtcDate", () => {
    it("accepts valid YYYY-MM-DD and ISO UTC dates", () => {
        assert.equal(parseExpiryUtcDate("2027-01-15"), "2027-01-15");
        assert.equal(parseExpiryUtcDate("2027-01-15T12:30:00Z"), "2027-01-15");
    });

    it("rejects impossible calendar dates and non-UTC formats", () => {
        assert.equal(parseExpiryUtcDate("2026-02-30"), null);
        assert.equal(parseExpiryUtcDate("2026-2-1"), null);
        assert.equal(parseExpiryUtcDate(""), null);
        assert.equal(parseExpiryUtcDate(null), null);
    });
});

describe("validateExceptions", () => {
    it("accepts empty composer and pnpm lists", () => {
        const result = validateExceptions({ composer: [], pnpm: [] }, { todayUtc: TODAY });

        assert.equal(result.valid, true);
        assert.deepEqual(result.errors, []);
    });

    it("accepts active exceptions with future expiresAt and non-empty reason", () => {
        const result = validateExceptions(
            {
                composer: [
                    {
                        advisoryId: "PKSA-tfq6-ydd8-dhbf",
                        package: "twig/twig",
                        reason: "Sandbox mode is never enabled in storefront templates.",
                        expiresAt: "2026-12-15",
                    },
                ],
                pnpm: [
                    {
                        id: "GHSA-1234-5678-9abc",
                        reason: "Dev-only transitive path awaiting upstream patch.",
                        expiresAt: "2027-01-01",
                    },
                ],
            },
            { todayUtc: TODAY },
        );

        assert.equal(result.valid, true);
    });

    it("rejects expiresAt equal to today UTC", () => {
        const result = validateExceptions(
            {
                composer: [],
                pnpm: [
                    {
                        id: "GHSA-1234-5678-9abc",
                        reason: "Temporary waiver.",
                        expiresAt: TODAY,
                    },
                ],
            },
            { todayUtc: TODAY },
        );

        assert.equal(result.valid, false);
        assert.match(result.errors[0], /expired/);
    });

    it("rejects expiresAt earlier than today UTC", () => {
        const result = validateExceptions(
            {
                composer: [
                    {
                        cve: "CVE-2026-0001",
                        reason: "Temporary waiver.",
                        expiresAt: "2026-12-13",
                    },
                ],
                pnpm: [],
            },
            { todayUtc: TODAY },
        );

        assert.equal(result.valid, false);
        assert.match(result.errors[0], /expired/);
    });

    it("rejects missing, empty, or whitespace-only reason", () => {
        const emptyResult = validateExceptions(
            {
                composer: [],
                pnpm: [
                    {
                        id: "GHSA-1234-5678-9abc",
                        reason: "   ",
                        expiresAt: "2027-01-01",
                    },
                ],
            },
            { todayUtc: TODAY },
        );

        assert.equal(emptyResult.valid, false);
        assert.match(emptyResult.errors[0], /reason/);
    });

    it("rejects entries without an advisory identifier or package", () => {
        const result = validateExceptions(
            {
                composer: [{ reason: "No target specified.", expiresAt: "2027-01-01" }],
                pnpm: [],
            },
            { todayUtc: TODAY },
        );

        assert.equal(result.valid, false);
        assert.match(result.errors[0], /identifier/);
    });
});

describe("filterPnpmAudit", () => {
    const sampleReport = JSON.stringify({
        actions: [],
        advisories: {
            "1099001": {
                id: 1099001,
                github_advisory_id: "GHSA-aaaa-bbbb-cccc",
                cves: ["CVE-2026-9999"],
                module_name: "example-pkg",
                severity: "high",
                title: "Prototype pollution in example-pkg",
            },
        },
        metadata: {},
    });

    it("flags advisories not covered by active exceptions", () => {
        const result = filterPnpmAudit(sampleReport, { composer: [], pnpm: [] }, { todayUtc: TODAY });

        assert.equal(result.ignored.length, 0);
        assert.equal(result.unignored.length, 1);
        assert.equal(result.unignored[0].id, "GHSA-aaaa-bbbb-cccc");
    });

    it("filters advisories matched by active GHSA or CVE exception", () => {
        const result = filterPnpmAudit(
            sampleReport,
            {
                composer: [],
                pnpm: [
                    {
                        id: "CVE-2026-9999",
                        package: "example-pkg",
                        reason: "Unreachable code path in production bundle.",
                        expiresAt: "2027-02-01",
                    },
                ],
            },
            { todayUtc: TODAY },
        );

        assert.equal(result.ignored.length, 1);
        assert.equal(result.unignored.length, 0);
    });

    it("throws on pnpm registry error payloads", () => {
        assert.throws(
            () =>
                filterPnpmAudit(
                    JSON.stringify({ error: { code: "ENETUNREACH", summary: "Registry unreachable" } }),
                    { composer: [], pnpm: [] },
                    { todayUtc: TODAY },
                ),
            /Registry unreachable/,
        );
    });
});

describe("filterComposerAudit", () => {
    const composerReport = JSON.stringify({
        advisories: {
            "twig/twig": [
                {
                    advisoryId: "PKSA-tfq6-ydd8-dhbf",
                    packageName: "twig/twig",
                    cve: "CVE-2026-133764",
                    title: "Sandbox policy bypass",
                    severity: "low",
                    sources: [{ name: "GitHubRepository", remoteId: "GHSA-rc9g-xwx4-rmfh" }],
                },
            ],
        },
        abandoned: [],
    });

    it("handles empty composer advisories array and no-packages message", () => {
        const cleanJson = filterComposerAudit(
            JSON.stringify({ advisories: [], abandoned: [] }),
            { composer: [], pnpm: [] },
            { todayUtc: TODAY },
        );
        const skipped = filterComposerAudit(
            "No packages - skipping audit.\n",
            { composer: [], pnpm: [] },
            { todayUtc: TODAY },
        );

        assert.deepEqual(cleanJson, { ignored: [], unignored: [] });
        assert.deepEqual(skipped, { ignored: [], unignored: [] });
    });

    it("filters composer advisories matched by active exception and leaves unmatched ones", () => {
        const filtered = filterComposerAudit(
            composerReport,
            {
                composer: [
                    {
                        ghsa: "GHSA-rc9g-xwx4-rmfh",
                        package: "twig/twig",
                        reason: "Twig sandbox is unused.",
                        expiresAt: "2027-03-01",
                    },
                ],
                pnpm: [],
            },
            { todayUtc: TODAY },
        );

        assert.equal(filtered.ignored.length, 1);
        assert.equal(filtered.unignored.length, 0);
    });
});

describe("runCli", () => {
    it("validates the committed .github/audit-exceptions.json file", () => {
        const out = [];
        const err = [];
        const code = runCli([], {
            stdout: (line) => out.push(line),
            stderr: (line) => err.push(line),
            todayUtc: TODAY,
        });

        assert.equal(code, 0);
        assert.deepEqual(err, []);
        assert.match(out[0], /Audit exceptions valid/);
    });

    it("returns non-zero when an exception file contains an expired entry", () => {
        const scratchDir = resolve(REPO_ROOT, ".claude-tmp", "audit-cli-test");
        mkdirSync(scratchDir, { recursive: true });
        const filePath = resolve(scratchDir, "expired.json");

        try {
            writeFileSync(
                filePath,
                JSON.stringify({
                    composer: [],
                    pnpm: [{ id: "GHSA-0000-0000-0000", reason: "Expired", expiresAt: TODAY }],
                }),
            );

            const err = [];
            const code = runCli(["--exceptions", filePath], {
                stdout: () => undefined,
                stderr: (line) => err.push(line),
                todayUtc: TODAY,
            });

            assert.equal(code, 1);
            assert.match(err.join("\n"), /expired/);
        } finally {
            rmSync(scratchDir, { recursive: true, force: true });
        }
    });
});

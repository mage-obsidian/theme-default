// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2024 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ECOSYSTEMS = ["composer", "pnpm"];
const ID_KEYS = ["id", "advisoryId", "advisory", "cve", "ghsa"];
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

const isPlainObject = (value) =>
    typeof value === "object" && value !== null && !Array.isArray(value);

export const currentUtcDate = (now = new Date()) => now.toISOString().slice(0, 10);

export const parseExpiryUtcDate = (value) => {
    if (typeof value !== "string") {
        return null;
    }

    if (DATE_ONLY_PATTERN.test(value)) {
        const parsed = new Date(`${value}T00:00:00.000Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
            return null;
        }

        return value;
    }

    if (ISO_UTC_PATTERN.test(value)) {
        const parsed = new Date(value);
        const dayPrefix = value.slice(0, 10);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dayPrefix) {
            return null;
        }

        return dayPrefix;
    }

    return null;
};

const extractEntryIds = (entry) => {
    const ids = [];
    let invalidKey = null;

    for (const key of ID_KEYS) {
        if (!(key in entry) || entry[key] === undefined) {
            continue;
        }

        const raw = entry[key];
        if (key === "id" && typeof raw === "number" && Number.isInteger(raw) && raw > 0) {
            ids.push(String(raw));
            continue;
        }

        if (typeof raw === "string" && raw.trim().length > 0) {
            ids.push(raw.trim());
            continue;
        }

        invalidKey = key;
        break;
    }

    return { ids, invalidKey };
};

export const validateExceptions = (data, { todayUtc = currentUtcDate() } = {}) => {
    const errors = [];

    if (!isPlainObject(data)) {
        return {
            valid: false,
            errors: ["Root value must be a JSON object with \"composer\" and \"pnpm\" arrays."],
            todayUtc,
        };
    }

    for (const key of Object.keys(data)) {
        if (!ECOSYSTEMS.includes(key)) {
            errors.push(`Unknown ecosystem key "${key}".`);
        }
    }

    for (const ecosystem of ECOSYSTEMS) {
        const entries = data[ecosystem];
        if (!Array.isArray(entries)) {
            errors.push(`"${ecosystem}" must be an array.`);
            continue;
        }

        entries.forEach((entry, index) => {
            const label = `${ecosystem}[${index}]`;
            if (!isPlainObject(entry)) {
                errors.push(`${label}: entry must be an object.`);
                return;
            }

            const { ids, invalidKey } = extractEntryIds(entry);
            if (invalidKey !== null) {
                errors.push(`${label}: "${invalidKey}" must be a non-empty string.`);
            }

            let hasPackage = false;
            if ("package" in entry && entry.package !== undefined) {
                if (typeof entry.package !== "string" || entry.package.trim().length === 0) {
                    errors.push(`${label}: "package" must be a non-empty string.`);
                } else {
                    hasPackage = true;
                }
            }

            if (invalidKey === null && ids.length === 0 && !hasPackage) {
                errors.push(
                    `${label}: entry must specify an advisory identifier (${ID_KEYS.join(", ")}) or "package".`,
                );
            }

            if (typeof entry.reason !== "string" || entry.reason.trim().length === 0) {
                errors.push(`${label}: "reason" must be a non-empty string.`);
            }

            const expiryDate = parseExpiryUtcDate(entry.expiresAt);
            if (expiryDate === null) {
                errors.push(`${label}: "expiresAt" must be a valid YYYY-MM-DD UTC date.`);
            } else if (expiryDate <= todayUtc) {
                errors.push(
                    `${label}: "expiresAt" (${entry.expiresAt}) is expired as of ${todayUtc} UTC.`,
                );
            }
        });
    }

    return {
        valid: errors.length === 0,
        errors,
        todayUtc,
    };
};

const matchesException = (entry, { ids, packageName }) => {
    const { ids: entryIds } = extractEntryIds(entry);
    const entryPackage = typeof entry.package === "string" ? entry.package.trim() : "";

    if (entryPackage.length > 0 && entryPackage !== packageName) {
        return false;
    }

    if (entryIds.length > 0) {
        return entryIds.some((candidate) => ids.has(candidate));
    }

    return entryPackage.length > 0;
};

const assertValidExceptions = (exceptions, todayUtc) => {
    const result = validateExceptions(exceptions, { todayUtc });
    if (!result.valid) {
        throw new Error(result.errors.join("\n"));
    }
};

export const filterPnpmAudit = (rawOutput, exceptions, { todayUtc = currentUtcDate() } = {}) => {
    assertValidExceptions(exceptions, todayUtc);

    if (typeof rawOutput !== "string" || rawOutput.trim().length === 0) {
        throw new Error("Empty pnpm audit output.");
    }

    let report;
    try {
        report = JSON.parse(rawOutput);
    } catch (error) {
        throw new Error(`Invalid JSON from pnpm audit: ${error.message}`);
    }

    if (!isPlainObject(report)) {
        throw new Error("Unexpected pnpm audit payload.");
    }

    if (report.error) {
        const summary =
            typeof report.error?.summary === "string"
                ? report.error.summary
                : JSON.stringify(report.error);
        throw new Error(`pnpm audit returned an error: ${summary}`);
    }

    if (!isPlainObject(report.advisories)) {
        throw new Error("pnpm audit output is missing the \"advisories\" object.");
    }

    const ignored = [];
    const unignored = [];

    for (const [key, advisory] of Object.entries(report.advisories)) {
        if (!isPlainObject(advisory)) {
            throw new Error(`Invalid pnpm advisory entry at key "${key}".`);
        }

        const packageName = typeof advisory.module_name === "string" ? advisory.module_name : "";
        const ids = new Set([key]);

        if (advisory.id !== undefined && advisory.id !== null) {
            ids.add(String(advisory.id));
        }
        if (typeof advisory.github_advisory_id === "string" && advisory.github_advisory_id) {
            ids.add(advisory.github_advisory_id);
        }
        if (Array.isArray(advisory.cves)) {
            for (const cve of advisory.cves) {
                if (typeof cve === "string" && cve) {
                    ids.add(cve);
                }
            }
        }
        if (typeof advisory.url === "string" && advisory.url) {
            ids.add(advisory.url);
        }

        const summary = {
            id: advisory.github_advisory_id || String(advisory.id ?? key),
            packageName,
            severity: typeof advisory.severity === "string" ? advisory.severity : "unknown",
            title: typeof advisory.title === "string" ? advisory.title : "",
        };

        if (exceptions.pnpm.some((entry) => matchesException(entry, { ids, packageName }))) {
            ignored.push(summary);
        } else {
            unignored.push(summary);
        }
    }

    return { ignored, unignored };
};

export const filterComposerAudit = (
    rawOutput,
    exceptions,
    { todayUtc = currentUtcDate() } = {},
) => {
    assertValidExceptions(exceptions, todayUtc);

    if (typeof rawOutput !== "string" || rawOutput.trim().length === 0) {
        throw new Error("Empty composer audit output.");
    }

    const trimmed = rawOutput.trim();
    if (trimmed === "No packages - skipping audit.") {
        return { ignored: [], unignored: [] };
    }

    let report;
    try {
        report = JSON.parse(trimmed);
    } catch (error) {
        throw new Error(`Invalid JSON from composer audit: ${error.message}`);
    }

    if (!isPlainObject(report)) {
        throw new Error("Unexpected composer audit payload.");
    }

    const rawAdvisories = report.advisories;
    const flattened = [];

    if (Array.isArray(rawAdvisories)) {
        for (const advisory of rawAdvisories) {
            flattened.push({ packageKey: "", advisory });
        }
    } else if (isPlainObject(rawAdvisories)) {
        for (const [packageKey, list] of Object.entries(rawAdvisories)) {
            if (!Array.isArray(list)) {
                throw new Error(`Invalid composer advisory list for "${packageKey}".`);
            }
            for (const advisory of list) {
                flattened.push({ packageKey, advisory });
            }
        }
    } else {
        throw new Error("composer audit output is missing \"advisories\".");
    }

    const ignored = [];
    const unignored = [];

    for (const { packageKey, advisory } of flattened) {
        if (!isPlainObject(advisory)) {
            throw new Error("Invalid composer advisory entry.");
        }

        const packageName =
            typeof advisory.packageName === "string" && advisory.packageName
                ? advisory.packageName
                : packageKey;
        const ids = new Set();

        if (typeof advisory.advisoryId === "string" && advisory.advisoryId) {
            ids.add(advisory.advisoryId);
        }
        if (typeof advisory.cve === "string" && advisory.cve) {
            ids.add(advisory.cve);
        }
        if (typeof advisory.link === "string" && advisory.link) {
            ids.add(advisory.link);
        }
        if (Array.isArray(advisory.sources)) {
            for (const source of advisory.sources) {
                if (typeof source?.remoteId === "string" && source.remoteId) {
                    ids.add(source.remoteId);
                }
            }
        }

        const summary = {
            id: advisory.advisoryId || advisory.cve || packageName,
            packageName,
            severity: typeof advisory.severity === "string" ? advisory.severity : "unknown",
            title: typeof advisory.title === "string" ? advisory.title : "",
        };

        if (exceptions.composer.some((entry) => matchesException(entry, { ids, packageName }))) {
            ignored.push(summary);
        } else {
            unignored.push(summary);
        }
    }

    return { ignored, unignored };
};

const defaultExceptionsPath = () =>
    resolve(dirname(fileURLToPath(import.meta.url)), "..", ".github", "audit-exceptions.json");

const readInput = (sourcePath, readStdin) =>
    sourcePath === "-" ? readStdin() : readFileSync(resolve(sourcePath), "utf8");

export const runCli = (
    argv,
    {
        stdout = (line) => console.log(line),
        stderr = (line) => console.error(line),
        todayUtc = currentUtcDate(),
        readStdin = () => readFileSync(0, "utf8"),
    } = {},
) => {
    let exceptionsPath = null;
    let pnpmReportPath = null;
    let composerReportPath = null;

    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg === "--exceptions") {
            exceptionsPath = argv[index + 1] ?? null;
            index += 1;
            if (!exceptionsPath) {
                stderr("Missing path after --exceptions.");
                return 1;
            }
        } else if (arg === "--pnpm") {
            pnpmReportPath = argv[index + 1] ?? null;
            index += 1;
            if (!pnpmReportPath) {
                stderr("Missing path after --pnpm.");
                return 1;
            }
        } else if (arg === "--composer") {
            composerReportPath = argv[index + 1] ?? null;
            index += 1;
            if (!composerReportPath) {
                stderr("Missing path after --composer.");
                return 1;
            }
        } else if (!arg.startsWith("-") && exceptionsPath === null) {
            exceptionsPath = arg;
        } else {
            stderr(`Unknown argument: ${arg}`);
            return 1;
        }
    }

    const resolvedExceptionsPath = exceptionsPath
        ? resolve(exceptionsPath)
        : defaultExceptionsPath();

    let exceptions;
    try {
        exceptions = JSON.parse(readFileSync(resolvedExceptionsPath, "utf8"));
    } catch (error) {
        stderr(`Failed to load ${resolvedExceptionsPath}: ${error.message}`);
        return 1;
    }

    const validation = validateExceptions(exceptions, { todayUtc });
    if (!validation.valid) {
        for (const message of validation.errors) {
            stderr(message);
        }
        return 1;
    }

    if (pnpmReportPath === null && composerReportPath === null) {
        stdout(
            `Audit exceptions valid (${exceptions.composer.length} composer, ${exceptions.pnpm.length} pnpm) as of ${todayUtc} UTC.`,
        );
        return 0;
    }

    let failed = false;

    if (composerReportPath !== null) {
        try {
            const raw = readInput(composerReportPath, readStdin);
            const { ignored, unignored } = filterComposerAudit(raw, exceptions, { todayUtc });
            if (unignored.length > 0) {
                stderr(`Composer audit found ${unignored.length} unignored advisory(ies):`);
                for (const item of unignored) {
                    stderr(`  - [${item.severity}] ${item.packageName} (${item.id}): ${item.title}`);
                }
                failed = true;
            } else {
                stdout(`Composer audit clean (${ignored.length} ignored by active exception).`);
            }
        } catch (error) {
            stderr(error.message);
            return 1;
        }
    }

    if (pnpmReportPath !== null) {
        try {
            const raw = readInput(pnpmReportPath, readStdin);
            const { ignored, unignored } = filterPnpmAudit(raw, exceptions, { todayUtc });
            if (unignored.length > 0) {
                stderr(`pnpm audit found ${unignored.length} unignored advisory(ies):`);
                for (const item of unignored) {
                    stderr(`  - [${item.severity}] ${item.packageName} (${item.id}): ${item.title}`);
                }
                failed = true;
            } else {
                stdout(`pnpm audit clean (${ignored.length} ignored by active exception).`);
            }
        } catch (error) {
            stderr(error.message);
            return 1;
        }
    }

    return failed ? 1 : 0;
};

const isDirectExecution = (() => {
    if (!process.argv[1]) {
        return false;
    }
    try {
        return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
})();

if (isDirectExecution) {
    process.exitCode = runCli(process.argv.slice(2));
}

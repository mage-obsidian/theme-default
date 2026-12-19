// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2026 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8");
const withoutTwigComments = (source: string): string => source.replace(/\{#[\s\S]*?#\}/g, "");

const bootstrap = (): string => {
    const source = read("Magento_Theme/templates/html/head/appearance.phtml");
    const match = source.match(/<<<'JS'\n([\s\S]*?)\nJS;/);
    if (!match?.[1]) {
        throw new Error("appearance.phtml carries no JS heredoc");
    }
    return match[1];
};

const switcher = (name: string): string =>
    `<fieldset data-appearance-switcher>${["light", "auto", "dark"]
        .map((value) => `<input type="radio" name="${name}" value="${value}" data-appearance-option>`)
        .join("")}</fieldset>`;

const checkedIn = (name: string): string | null =>
    document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? null;

describe("appearance switcher in the mobile menu", () => {
    const dialog = withoutTwigComments(read("Magento_Theme/templates/html/header/native/mobile-menu-dialog.twig"));

    it("renders the switcher inside the menu dialog when appearance is enabled", () => {
        const inside = dialog.slice(dialog.indexOf("<dialog"), dialog.indexOf("</dialog>"));

        expect(inside).toMatch(/config\('mage_obsidian\/appearance\/enabled'\)/);
        expect(inside).toMatch(/include 'Magento_Theme::html\/header\/appearance-switcher\.twig'/);
    });

    it("gives the menu copy its own radio group and touch-sized targets", () => {
        const include = dialog.slice(dialog.indexOf("include 'Magento_Theme::html/header/appearance-switcher.twig'"));

        expect(include).toMatch(/radioName: 'obsidian-appearance-menu'/);
        expect(include).toMatch(/touch: true/);
    });

    it("keeps the desktop group name and lets a caller pick another one", () => {
        const template = withoutTwigComments(read("Magento_Theme/templates/html/header/appearance-switcher.twig"));

        expect(template).toMatch(/radioName\|default\('obsidian-appearance'\)/);
        expect(template).toMatch(/name="\{\{ groupName \}\}"/);
    });
});

describe("appearance bootstrap with more than one switcher on the page", () => {
    beforeEach(() => {
        window.localStorage.clear();
        document.documentElement.removeAttribute("data-appearance");
        document.body.innerHTML = switcher("obsidian-appearance") + switcher("obsidian-appearance-menu");
        new Function(bootstrap())();
        document.dispatchEvent(new Event("DOMContentLoaded"));
    });

    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("marks the stored choice in every switcher, not only the first", () => {
        expect(checkedIn("obsidian-appearance")).toBe("auto");
        expect(checkedIn("obsidian-appearance-menu")).toBe("auto");
    });

    it("mirrors a choice made in the menu onto the desktop switcher and applies it", () => {
        const dark = document.querySelector<HTMLInputElement>('input[name="obsidian-appearance-menu"][value="dark"]');
        dark!.checked = true;
        dark!.dispatchEvent(new Event("change", { bubbles: true }));

        expect(checkedIn("obsidian-appearance")).toBe("dark");
        expect(document.documentElement.getAttribute("data-appearance")).toBe("dark");
        expect(window.localStorage.getItem("obsidian-appearance")).toBe("dark");
    });
});

// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2024 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
import { beforeEach, describe, expect, it } from "vitest";
import { canWriteLocalStorage, revealLocalStorageNotice } from "./local-storage-notice.ts";

const notice = (): HTMLElement => {
    document.body.innerHTML = `<div id="local_storage_notice" class="notice hidden"></div>`;

    return document.querySelector("#local_storage_notice") as HTMLElement;
};

const refused = (): Storage => {
    throw new DOMException("The operation is insecure.", "SecurityError");
};

const full = (): Storage =>
    ({
        setItem: () => {
            throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        },
        removeItem: () => undefined,
    }) as unknown as Storage;

beforeEach(() => {
    document.body.innerHTML = "";
    window.localStorage.clear();
});

describe("canWriteLocalStorage", () => {
    it("is true when a value can be written and removed", () => {
        expect(canWriteLocalStorage()).toBe(true);
    });

    it("leaves no probe value behind", () => {
        canWriteLocalStorage();

        expect(window.localStorage.length).toBe(0);
    });

    it("is false when the browser refuses access to storage", () => {
        expect(canWriteLocalStorage(refused)).toBe(false);
    });

    it("is false when a write throws", () => {
        expect(canWriteLocalStorage(full)).toBe(false);
    });
});

describe("revealLocalStorageNotice", () => {
    it("keeps the notice hidden when storage works", () => {
        const element = notice();

        revealLocalStorageNotice();

        expect(element.classList.contains("hidden")).toBe(true);
    });

    it("reveals the notice when storage is refused", () => {
        const element = notice();

        revealLocalStorageNotice(document, refused);

        expect(element.classList.contains("hidden")).toBe(false);
    });

    it("reveals the notice when a write throws", () => {
        const element = notice();

        revealLocalStorageNotice(document, full);

        expect(element.classList.contains("hidden")).toBe(false);
    });

    it("does nothing on a page without the notice", () => {
        expect(() => revealLocalStorageNotice(document, refused)).not.toThrow();
    });
});

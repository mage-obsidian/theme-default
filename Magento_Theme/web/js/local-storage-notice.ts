// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2024 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
const PROBE_KEY = "mage-obsidian-test-local-storage";
const NOTICE_SELECTOR = "#local_storage_notice";

type StorageAccess = () => Storage;

const browserStorage: StorageAccess = () => window.localStorage;

export function canWriteLocalStorage(storage: StorageAccess = browserStorage): boolean {
    try {
        const store = storage();
        store.setItem(PROBE_KEY, "1");
        store.removeItem(PROBE_KEY);

        return true;
    } catch {
        return false;
    }
}

export function revealLocalStorageNotice(
    root: ParentNode = document,
    storage: StorageAccess = browserStorage,
): void {
    if (!canWriteLocalStorage(storage)) {
        root.querySelector(NOTICE_SELECTOR)?.classList.remove("hidden");
    }
}

revealLocalStorageNotice();

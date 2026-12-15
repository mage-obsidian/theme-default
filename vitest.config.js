// This file is part of the MageObsidian - Default Theme project.
//
// SPDX-FileCopyrightText: 2024 Jeanmarcos Juarez
// SPDX-License-Identifier: MIT
import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "happy-dom",
        include: ["Magento_*/web/**/*.test.{js,ts}", "tests/**/*.test.ts"],
    },
});

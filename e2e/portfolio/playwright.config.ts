// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import path from 'node:path'

import { defineConfig, devices } from '@playwright/test'

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
    expect: {
        timeout: 15_000,
    },
    testDir: './tests',
    /* Funds the validator and creates the per-worker ledger users. Runs once. */
    globalSetup: './tests/global-setup.ts',
    /*
     * Run tests in files in parallel. Otherwise the five transfer tests all
     * land on one worker and the other sits idle for the last ~70s.
     */
    fullyParallel: true,
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: !!process.env.CI,
    /* Retry on CI only */
    retries: process.env.CI ? 2 : 0,
    /*
     * These tests mostly wait on the ledger instead of using CPU, so a couple
     * running at once costs almost no extra CPU.
     *
     * Do not raise this without measuring. At 4 workers Canton alone takes 3
     * cores and ledger waits double, which makes the run slower and flakier
     * than at 2, and CI runners have 4 cores in total. PW_WORKERS overrides it.
     *
     * Only safe because each worker connects to the gateway as its own user and
     * so does not share a primary wallet. See tests/utils.ts.
     */
    workers: Number(process.env.PW_WORKERS ?? 2),
    /* Reporter to use. See https://playwright.dev/docs/test-reporters */
    reporter: 'html',
    /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
    use: {
        /* Base URL to use in actions like `await page.goto('/')`. */
        // baseURL: 'http://localhost:3030',

        /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
        trace: process.env.CI ? 'on-first-retry' : 'on',
        video: process.env.CI ? 'on-first-retry' : 'on',
        /* Dates are formatted in the browser's locale, see tests/utils.ts */
        locale: 'en-US',
    },

    /* Configure projects for major browsers */
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },

        // {
        //     name: 'firefox',
        //     use: { ...devices['Desktop Firefox'] },
        // },

        // {
        //     name: 'webkit',
        //     use: { ...devices['Desktop Safari'] },
        // },

        /* Test against mobile viewports. */
        // {
        //   name: 'Mobile Chrome',
        //   use: { ...devices['Pixel 5'] },
        // },
        // {
        //   name: 'Mobile Safari',
        //   use: { ...devices['iPhone 12'] },
        // },

        /* Test against branded browsers. */
        // {
        //   name: 'Microsoft Edge',
        //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
        // },
        // {
        //   name: 'Google Chrome',
        //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
        // },
    ],

    // CI already serves the preview build (ecosystem.ci.config.js). Starting
    // another Vite there would fight it for 8081. Locally, reuse a dev server
    // or start one.
    ...(process.env.CI
        ? {}
        : {
              webServer: {
                  command: 'pnpm exec vite --port 8081 --strictPort',
                  cwd: path.resolve(
                      import.meta.dirname,
                      '../../examples/portfolio'
                  ),
                  url: 'http://localhost:8081',
                  reuseExistingServer: true,
                  timeout: 120_000,
              },
          }),
})

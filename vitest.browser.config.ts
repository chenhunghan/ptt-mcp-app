import { mergeConfig } from "vitest/config";
import base from "./vitest.config.ts";

/** The pages in Chromium: `npm run test:browser`, the first time after `npx playwright install chromium`. */
const config = mergeConfig(base, { test: { hookTimeout: 60_000 } });
config.test.include = ["test/browser/**/*.test.ts"];
config.test.exclude = [];
export default config;

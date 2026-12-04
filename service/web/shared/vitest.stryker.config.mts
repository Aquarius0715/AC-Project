// Vitest for the mutation tests (mutation.yml, IR983): without the guards that read the source files themselves, since Stryker
// writes its changes into those files, and without the copies it keeps of them.
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.mts";

export default mergeConfig(base, defineConfig({
  test: {
    exclude: [
      "**/.stryker-tmp/**",
      "lib/tests/contract.test.ts",
      "lib/tests/contractInputs.test.ts",
      "lib/tests/controls.test.ts",
      "lib/tests/i18n.test.ts",
      "lib/tests/icons.test.ts",
      "lib/tests/partnerHistory.test.ts",
      "lib/tests/serverActionFailures.test.ts",
      "lib/tests/styleHashes.test.ts",
      "lib/tests/themeContrast.test.ts",
    ],
  },
}));

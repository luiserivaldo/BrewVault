import eslint from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "vendor/**",
      "node_modules/**",
      "**/dist/**",
      "output/**",
      "apps/desktop/src-tauri/binaries/**",
      "apps/desktop/src-tauri/resources/**",
      "apps/desktop/src-tauri/target/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,mjs,ts}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["apps/**/*.ts", "packages/*/src/**/*.ts"],
    ignores: ["packages/renderer/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/vendor/homebrewery/**", "vendor/homebrewery/**"],
              message: "Only packages/renderer may import the pinned Homebrewery checkout.",
            },
          ],
        },
      ],
    },
  },
);

import eslint from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["vendor/**", "node_modules/**", "**/dist/**", "output/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,ts}"],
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

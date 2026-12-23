import js from "@eslint/js";
import globals from "globals";
export default [
  { ignores: ["extension/socket.js"] },
  js.configs.recommended,
  {
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: {
        ...globals.node,
        ...globals.browser,
        ...globals.serviceworker,
        chrome: "readonly",
        io: "readonly",
        discoverAccounts: "readonly",
        verifyIdentity: "readonly",
        meetEvidence: "readonly",
        acknowledgeClose: "readonly",
        closeAssignedTabs: "readonly",
        GEMINI_ADAPTER: "readonly",
      },
    },
    rules: {
      "no-unused-vars": [
        "error",
        { args: "none", varsIgnorePattern: "^[A-Z]" },
      ],
      "no-control-regex": "off",
    },
  },
];

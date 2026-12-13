import { defineConfig } from "oxlint";

export default defineConfig({
    $schema: "./node_modules/oxlint/configuration_schema.json",

    ignorePatterns: [
        "**/node_modules/",
        "dist/",
        "quasar.config.*.temporary.compiled*",
        ".quasar/",
        "src-cordova/",
        "src-capacitor/",
        "src/router/typed-router.d.ts"
    ],

    options: {
        typeAware: true,
        typeCheck: true,
        maxWarnings: 10
    },

    plugins: [
        "typescript",
        "vue",
        "import",
        "eslint",
        "promise",
        "unicorn",
        "jsdoc"
    ],

    categories: {
        correctness: "error"
        // style: 'error',
        // pedantic: 'warn',
        // suspicious: 'error',
        // perf: 'error',
        // restriction: 'error'
    },

    rules: {
        curly: ["error", "all"],
        "typescript/no-explicit-any": "error",
        "jsdoc/require-param": "error",
        "jsdoc/require-param-description": "error",
        "jsdoc/require-returns": "error",
        "jsdoc/require-returns-description": "error"
    },

    env: {
        builtin: true
    }
});

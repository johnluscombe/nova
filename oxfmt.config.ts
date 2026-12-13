import { defineConfig } from "oxfmt";

export default defineConfig({
    $schema: "./node_modules/oxfmt/configuration_schema.json",

    ignorePatterns: [
        "**/node_modules/",
        "dist/",
        "quasar.config.*.temporary.compiled*",
        ".quasar/",
        "src-cordova/",
        "src-capacitor/",
        "src/router/typed-router.d.ts"
    ],

    sortImports: {
        groups: [
            ["builtin", "type-builtin"],
            ["external", "type-external"],
            "nova-libraries",
            [
                "internal",
                "type-internal",
                "subpath",
                "type-subpath",
                "parent",
                "type-parent",
                "sibling",
                "type-sibling",
                "index",
                "type-index",
                "style",
                "type",
                "unknown"
            ]
        ],
        customGroups: [
            {
                groupName: "nova-libraries",
                elementNamePattern: ["@nova/*", "@spectra/*"]
            }
        ],
        newlinesBetween: false,
        sortSideEffects: false
    },

    printWidth: 80,
    arrowParens: "avoid",
    bracketSpacing: true,
    bracketSameLine: true,
    htmlWhitespaceSensitivity: "ignore",
    semi: true,
    singleQuote: false,
    quoteProps: "as-needed",
    tabWidth: 4,
    trailingComma: "none",
    useTabs: false,
    vueIndentScriptAndStyle: false
});

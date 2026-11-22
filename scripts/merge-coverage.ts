import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mergeCoverage } from "../tests/coverage/merge-coverage.ts";

const combined = mergeCoverage([
    JSON.parse(readFileSync("coverage/unit/coverage-final.json", "utf8")),
    JSON.parse(
        readFileSync("coverage/playwright/coverage-playwright.json", "utf8")
    )
]);

mkdirSync("coverage/combined/merged", { recursive: true });
writeFileSync(
    "coverage/combined/merged/coverage.json",
    JSON.stringify(combined.toJSON())
);

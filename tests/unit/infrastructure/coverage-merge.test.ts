import { expect, test } from "vitest";
import { mergeCoverage } from "../../coverage/merge-coverage.ts";

test("unit and renderer coverage combine Windows source paths without duplicate files", () => {
    const coverage = (file: string, hits: number) => ({
        [file]: {
            path: file,
            statementMap: {
                0: {
                    start: { line: 1, column: 0 },
                    end: { line: 1, column: 10 }
                }
            },
            s: { 0: hits },
            fnMap: {},
            f: {},
            branchMap: {},
            b: {}
        }
    });
    const merged = mergeCoverage([
        coverage("C:\\repo\\src\\app.ts", 0),
        coverage("C:/repo/src/app.ts", 1),
        coverage("C:/repo/src/other.ts", 0)
    ]);

    expect(merged.files()).toEqual([
        "C:/repo/src/app.ts",
        "C:/repo/src/other.ts"
    ]);
    expect(
        merged.fileCoverageFor("C:/repo/src/app.ts").toSummary().lines.pct
    ).toBe(100);
    expect(merged.getCoverageSummary().lines.pct).toBe(50);
});

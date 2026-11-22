import coverageLibrary, {
    type CoverageMapData,
    type FileCoverageData
} from "istanbul-lib-coverage";
import path from "node:path";

/** Merge the same source file once even when Windows tools disagree on path separators. */
export function mergeCoverage(inputs: CoverageMapData[]) {
    const merged = coverageLibrary.createCoverageMap({});

    for (const input of inputs) {
        for (const file of Object.values(input)) {
            const data = coverageLibrary
                .createFileCoverage(file)
                .toJSON() as FileCoverageData;
            const forward = file.path.replaceAll("\\", "/");
            const absolute =
                /^[a-z]:\//i.test(forward) || forward.startsWith("/")
                    ? forward
                    : path.resolve(forward).replaceAll("\\", "/");

            merged.addFileCoverage({
                ...data,
                path: path.posix.normalize(absolute)
            });
        }
    }

    return merged;
}

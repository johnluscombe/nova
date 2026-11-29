import { histogramBins } from "./histogram-bins";
import type { HistogramData } from "@/types/histogram";
import type { ImageInfo } from "@/types/image";
import { insidePolygon } from "@/types/region";
import type { PolygonPoint } from "@nova/plugin-sdk";
import { previewRegionStatistics } from "./region-statistics";

/** Merge adjacent native bins exactly, without reconstructing or resampling source values. */
export function rebinHistogram(
    data: HistogramData,
    bins: number
): HistogramData {
    if (
        !data.counts.length ||
        bins >= data.counts.length ||
        data.counts.length % bins !== 0
    ) {
        return data;
    }
    const step = data.counts.length / bins;
    return {
        ...data,
        counts: Array.from({ length: bins }, (_, index) =>
            data.counts
                .slice(index * step, (index + 1) * step)
                .reduce((sum, count) => sum + count, 0)
        ),
        edges: [
            ...Array.from(
                { length: bins },
                (_, index) => data.edges[index * step]!
            ),
            data.edges.at(-1)!
        ]
    };
}

/** Prefer bounded native region histograms, then native row samples, then explicitly labelled preview luminance. */
export async function readHistogram(
    image: ImageInfo,
    polygon?: PolygonPoint[]
): Promise<HistogramData> {
    if (image.supportsSourceRegions && image.width && image.height) {
        const region = polygon ?? [
            { row: 0, column: 0 },
            { row: 0, column: image.width },
            { row: image.height, column: image.width },
            { row: image.height, column: 0 }
        ];
        const result = await window.images!.region(
            image.path,
            image.pluginId,
            region,
            image.scaling,
            ...(image.rasterBand !== undefined ? [image.rasterBand] : [])
        );
        if (result.histogram) {
            return {
                ...result.histogram,
                valueLabel: result.valueLabel,
                sampleCount: result.sampleCount,
                sampled: result.sampled,
                origin: "source"
            };
        }
    }
    if (image.supportsSourceSlices && image.height && image.width) {
        const values: number[] = [];
        const top = polygon
            ? Math.max(
                  0,
                  Math.floor(Math.min(...polygon.map(point => point.row)))
              )
            : 0;
        const bottom = polygon
            ? Math.min(
                  image.height,
                  Math.ceil(Math.max(...polygon.map(point => point.row)))
              )
            : image.height;
        const height = bottom - top;
        const rows = Math.min(16, height);
        let valueLabel = "Source values",
            sampled = rows !== height;
        for (let index = 0; index < rows; index++) {
            const row =
                rows === height
                    ? top + index
                    : Math.min(
                          bottom - 1,
                          top + Math.floor(((index + 0.5) * height) / rows)
                      );
            const slice = await window.images!.slice(
                image.path,
                image.pluginId,
                "horizontal",
                row,
                image.scaling,
                ...(image.rasterBand !== undefined ? [image.rasterBand] : [])
            );
            valueLabel = slice.valueLabel;
            sampled ||= slice.points.length < image.width;
            for (const point of slice.points) {
                if (
                    point.value !== null &&
                    Number.isFinite(point.value) &&
                    (!polygon ||
                        insidePolygon(row + 0.5, point.position + 0.5, polygon))
                ) {
                    values.push(point.value);
                }
            }
        }
        return {
            ...histogramBins(values),
            valueLabel,
            sampleCount: values.length,
            sampled,
            origin: "source"
        };
    }
    const result = await previewRegionStatistics(image, polygon, true);
    return {
        ...result.histogram!,
        valueLabel: result.valueLabel,
        sampleCount: result.sampleCount,
        sampled: result.sampled,
        origin: "preview"
    };
}

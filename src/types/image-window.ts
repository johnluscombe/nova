import type { ColorScale } from "./color-scale";
import type { ImageInfo } from "./image";
import type { NamedPolygon, PolygonPoint, RegionStatistics } from "./region";
import type { SliceData, SliceSelection } from "./slice";
import type { WindowRect, WindowRegion } from "@/utils/window-geometry";

/**
 * Runtime widget state; persistence is deliberately limited by
 * SavedImageWindow.
 */
export interface ImageWindow {
    /** Responsive arranged area and the preceding free-window geometry. */
    placement?: WindowRegion;

    restoreRect?: WindowRect;

    /** Non-destructive video display edits and runtime decode readiness. */
    videoAppearance?: import("./video-view").VideoAppearance;

    videoReady?: boolean;

    /** Per-window playback preferences for the current session. */
    videoSpeed?: number;

    videoLoop?: boolean;

    /** Original display name retained by in-window edits. */
    displayName?: string;

    /** Membership in the shared relative-position navigation group. */
    linked?: boolean;

    /** Source view retained when temporarily unlinked or minimized. */
    navigation?: import("./image-link").ImageLinkView;

    /** Per-image scalar clipping and display palette, preserved with the scenario. */
    colorScale?: ColorScale;

    /** Colored standard-image preview; source preview remains available for analysis. */
    colorPreviewDataUrl?: string;

    /** Session-local widget identifier used for asynchronous updates. */
    id: number;

    image: ImageInfo;

    /** Current window geometry in workspace CSS pixels. */
    rect: WindowRect;

    minimized: boolean;

    maximized: boolean;

    /** Stacking order within the workspace. */
    z: number;

    error?: string;

    loading?: boolean;

    metadataOpen?: boolean;

    statisticsOpen?: boolean;

    sliceEnabled?: boolean;

    pixelValuesEnabled?: boolean;

    axesEnabled?: boolean;

    polygonDrawing?: boolean;

    cropping?: boolean;

    /** Selected polygon in source pixel-edge coordinates. */
    region?: PolygonPoint[];

    /** Saved region library and currently selected entry; clearing a selection keeps the library. */
    polygons?: NamedPolygon[];

    activePolygonId?: string;

    regionResult?: RegionStatistics;

    regionBusy?: boolean;

    regionError?: string;

    /** Monotonic request token used to discard stale region responses. */
    regionVersion?: number;

    /**
     * Whole-image percentiles computed from the display preview as a fallback.
     */
    previewWholeStatistics?: Record<string, number | null>;

    previewWholeSampled?: boolean;

    wholeStatisticsBusy?: boolean;

    previewStatisticsError?: string;

    /**
     * Diagnostic slide identifier when this window shows a formation product.
     */
    formationProductId?: string;

    /** Selected embedded or attached axis source. */
    metadataAxesSource?: string;

    /**
     * Present for line-graph widgets; retains source identity and unconverted
     * samples.
     */
    graph?: {
        data?: SliceData;

        rawData?: SliceData;

        /** Captured linked sources, selections, and raw samples used for legends and rescaling. */
        series?: {
            source: ImageInfo;

            sourceId: number;

            selection: SliceSelection;

            rawData: SliceData;
        }[];

        source: ImageInfo;

        sourceId?: number | undefined;

        selection: SliceSelection;
    };
}

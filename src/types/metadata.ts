import type { ImageAxes } from "./axes";

/**
 * Recursive JSON-compatible value, excluding undefined, functions, and class
 * instances.
 */
export type JsonValue =
    | null
    | boolean
    | number
    | string
    | JsonValue[]
    | { [key: string]: JsonValue };

/**
 * A JSON sidecar associated with an image. Read or parse failures are retained
 * alongside its identity for display.
 */
export interface MetadataAttachment {
    path: string;

    name: string;

    /**
     * Parsed JSON payload, kept unknown until a consumer validates its schema.
     */
    data?: unknown;

    /** Plugin-validated axes for this attachment and source grid. */
    axisInterpretation?: MetadataAxisInterpretation & {
        width: number;
        height: number;
    };

    axesError?: string;

    /** Read or parse failure; other attachments remain usable. */
    error?: string;
}

/** Source information available to metadata interpretation hooks. */
export interface MetadataImageContext {
    name: string;

    width?: number | undefined;

    height?: number | undefined;

    metadata?: Record<string, string | number | boolean | null>;
}

/** A plugin's proposed coordinate mapping and automatic-selection policy. */
export interface MetadataAxisInterpretation {
    axes: ImageAxes;

    schema: string;

    automatic: boolean;
}

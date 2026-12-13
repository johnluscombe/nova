/** Supported sources handled by the common numerical data importer. */
export type DataImportFormat = "raw" | "npy" | "npz" | "mat" | "hdf5" | "csv";

/** A numeric variable or dataset available for image display. */
export interface ImportDataset {
    /** Original variable or HDF5 dataset path. */
    name: string;

    /** Source dimensions in logical array order. */
    shape: number[];

    /** Source sample type or MATLAB class. */
    dtype: string;

    /** Whether this variable can be opened as a numeric image. */
    supported: boolean;
}

/** Persistent interpretation of one numeric source, independent of display scaling. */
export type DataImportConfiguration = {
    /** Identifies configurations written by this importer. */
    kind: "nova-data-import-v1";

    /** Absolute original source path; source bytes are never changed. */
    source: string;

    /** Selected source decoder. */
    format: DataImportFormat;

    /** Selected array, MATLAB variable, or HDF5 dataset path. */
    dataset: string;

    /** Expected logical source shape. */
    shape: number[];

    /** Dimension assigned to image rows; -1 supplies a single virtual row. */
    rowAxis: number;

    /** Dimension assigned to columns; -1 supplies a single virtual column. */
    columnAxis: number;

    /** Zero-based selections for dimensions outside the displayed plane. */
    indices: number[];

    /** Raw sample type, including byte order through the separate field. */
    dtype: string;

    /** Raw byte order. */
    byteOrder: "little" | "big";

    /** Number of bytes before raw sample data. */
    offset: number;

    /** CSV separator, or auto for detection. */
    delimiter: string;

    /** Number of leading CSV rows excluded from numeric samples. */
    headerRows: number;

    /** Interpret CSV as a matrix or select a single value column. */
    csvLayout: "matrix" | "columns";

    /** Zero-based CSV value column for column layout. */
    valueColumn: number;

    /** Optional CSV coordinate column; -1 uses indices. */
    xColumn: number;

    /** Optional coordinate arrays in the same NPZ/HDF5/MAT source. */
    rowCoordinates: string;

    columnCoordinates: string;

    /** Axis captions and regular coordinate mapping. */
    rowLabel: string;

    columnLabel: string;

    rowUnit: "pixel" | "m" | "s" | "Hz" | "degree";

    columnUnit: "pixel" | "m" | "s" | "Hz" | "degree";

    rowOrigin: number;

    columnOrigin: number;

    rowSpacing: number;

    columnSpacing: number;
};

/** Header inspection returned without rendering or reading full HDF5/NPY arrays. */
export interface DataImportInspection {
    format: DataImportFormat;

    datasets: ImportDataset[];

    defaults: Partial<DataImportConfiguration>;

    notes: string[];

    /** CSV column captions in source order, when available. */
    columns?: string[];
}

/** Bounded preview of the configured source plane. */
export interface DataImportPreview {
    width: number;

    height: number;

    dtype: string;

    previewDataUrl: string;

    values: (number | string | null)[][];
}

/** One host-owned request to configure an import. */
export interface DataImportRequest {
    id: string;

    filePath: string;
}

/**
 * Create independent form defaults for a newly selected source.
 *
 * @param source - Original source product, image, or dataset.
 * @returns Independent importer defaults for the selected source.
 */
export function defaultImportConfiguration(
    source: string
): DataImportConfiguration {
    return {
        kind: "nova-data-import-v1",
        source,
        format: "raw",
        dataset: "",
        shape: [],
        rowAxis: -1,
        columnAxis: -1,
        indices: [],
        dtype: "float32",
        byteOrder: "little",
        offset: 0,
        delimiter: "auto",
        headerRows: 0,
        csvLayout: "matrix",
        valueColumn: 0,
        xColumn: -1,
        rowCoordinates: "",
        columnCoordinates: "",
        rowLabel: "Row",
        columnLabel: "Column",
        rowUnit: "pixel",
        columnUnit: "pixel",
        rowOrigin: 0,
        columnOrigin: 0,
        rowSpacing: 1,
        columnSpacing: 1
    };
}

/**
 * Validate bounded importer configuration before persisting or restoring it.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Whether the value is a supported importer configuration.
 */
export function isDataImportConfiguration(
    value: unknown
): value is DataImportConfiguration {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return false;
    }
    const item = value as DataImportConfiguration;
    return (
        item.kind === "nova-data-import-v1" &&
        typeof item.source === "string" &&
        item.source.length > 0 &&
        item.source.length < 32768 &&
        ["raw", "npy", "npz", "mat", "hdf5", "csv"].includes(item.format) &&
        Array.isArray(item.shape) &&
        item.shape.length <= 16 &&
        item.shape.every(size => Number.isSafeInteger(size) && size > 0) &&
        Array.isArray(item.indices) &&
        item.indices.length === item.shape.length &&
        item.indices.every(
            (index, axis) =>
                Number.isSafeInteger(index) &&
                index >= 0 &&
                index < item.shape[axis]!
        ) &&
        [item.rowAxis, item.columnAxis].every(
            axis =>
                Number.isSafeInteger(axis) &&
                axis >= -1 &&
                axis < item.shape.length
        ) &&
        (item.rowAxis === -1 || item.rowAxis !== item.columnAxis) &&
        [
            item.dataset,
            item.dtype,
            item.rowCoordinates,
            item.columnCoordinates,
            item.rowLabel,
            item.columnLabel
        ].every(text => typeof text === "string" && text.length < 4096) &&
        ["little", "big"].includes(item.byteOrder) &&
        Number.isSafeInteger(item.offset) &&
        item.offset >= 0 &&
        typeof item.delimiter === "string" &&
        (item.delimiter === "auto" || item.delimiter.length === 1) &&
        Number.isSafeInteger(item.headerRows) &&
        item.headerRows >= 0 &&
        item.headerRows <= 10000 &&
        ["matrix", "columns"].includes(item.csvLayout) &&
        Number.isSafeInteger(item.valueColumn) &&
        item.valueColumn >= 0 &&
        Number.isSafeInteger(item.xColumn) &&
        item.xColumn >= -1 &&
        [item.rowLabel, item.columnLabel].every(
            label => !!label.trim() && label.length <= 100
        ) &&
        [item.rowUnit, item.columnUnit].every(unit =>
            ["pixel", "m", "s", "Hz", "degree"].includes(unit)
        ) &&
        [
            item.rowOrigin,
            item.columnOrigin,
            item.rowSpacing,
            item.columnSpacing
        ].every(Number.isFinite) &&
        item.rowSpacing !== 0 &&
        item.columnSpacing !== 0
    );
}

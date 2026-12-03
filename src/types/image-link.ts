/** Normalized image-edge position shared without assuming common map geometry. */
export interface ImageLinkPoint {
    x: number;

    y: number;
}

/** Zoom relative to fit, centered on a normalized source position. */
export interface ImageLinkView extends ImageLinkPoint {
    zoom: number;
}

export const DEFAULT_IMAGE_VIEW: Readonly<ImageLinkView> = {
    x: 0.5,
    y: 0.5,
    zoom: 1
};

/** Accept only bounded, finite workspace navigation state. */
export function isImageLinkView(value: unknown): value is ImageLinkView {
    if (!value || typeof value !== "object") {
        return false;
    }
    const view = value as ImageLinkView;
    return (
        Number.isFinite(view.x) &&
        view.x >= 0 &&
        view.x <= 1 &&
        Number.isFinite(view.y) &&
        view.y >= 0 &&
        view.y <= 1 &&
        Number.isFinite(view.zoom) &&
        view.zoom >= 1 &&
        view.zoom <= 32
    );
}

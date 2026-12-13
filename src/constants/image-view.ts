/** Fit-relative zoom bounds shared by the ribbon, image/video views, and saved state. */
export const MIN_IMAGE_ZOOM = 1;
export const MAX_IMAGE_ZOOM = 32;
/** Multiplicative increment for ribbon and keyboard zoom commands. */
export const ZOOM_STEP_FACTOR = 1.25;
/** Clamp wheel deltas before exponential zoom so high-resolution devices stay usable. */
export const MAX_ZOOM_WHEEL_DELTA = 100;
export const WHEEL_ZOOM_SENSITIVITY = 0.005;
/** Normalized image distance moved by one keyboard pan command. */
export const KEYBOARD_PAN_FRACTION = 0.05;
/** Time a changed zoom percentage remains visible in the viewport. */
export const ZOOM_STATUS_DURATION_MS = 1500;

/** Editing previews allow more magnification than ordinary image windows. */
export const MAX_EDITOR_PREVIEW_ZOOM = 64;

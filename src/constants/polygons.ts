/** Closed source regions must have at least three and at most this many vertices. */
export const MIN_POLYGON_VERTICES = 3;
export const MAX_POLYGON_VERTICES = 256;
/** Separate resource bound on a single image's persistent polygon library. */
export const MAX_NAMED_POLYGONS = 256;
/** Maximum length of a user-visible saved region name. */
export const MAX_POLYGON_NAME_LENGTH = 80;

/** Viewport radius for closing a draft by clicking its first point. */
export const POLYGON_CLOSE_RADIUS_PX = 8;
/** Source-pixel distance below which consecutive clicks represent the same point. */
export const REPEATED_VERTEX_TOLERANCE = 1e-8;

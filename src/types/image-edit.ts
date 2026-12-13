import { standardImageFormat } from "../../src-electron/electron-assets/image-formats";
import type { ImageInfo } from "./image";

/** Lossless quarter turns and reflections supported by ordinary image editing. */
export type ImageTransform =
    | "rotate-left"
    | "rotate-right"
    | "flip-horizontal"
    | "flip-vertical";

export {
    standardImageFormats,
    standardImageFormat
} from "../../src-electron/electron-assets/image-formats";

/**
 * Ordinary display images use editor tools; numerical rasters retain
 * scientific tools.
 *
 * @param image - Source image information and its current viewing state.
 * @returns Ordinary display images use editor tools; numerical rasters retain
 * scientific tools.
 */
export function isStandardImage(image: ImageInfo): boolean {
    return !image.imageTab && !!standardImageFormat(image.path);
}

/** Standard editor sections offered by the ribbon and shared adjustment dialog. */
export type ImageEditorTool =
    | "background"
    | "erase"
    | "draw"
    | "brightness"
    | "contrast"
    | "recolor"
    | "effects"
    | "transparency"
    | "resize";

export const imageEditorTools: {
    value: ImageEditorTool;
    label: string;
    icon: string;
}[] = [
    { value: "background", label: "Remove Background", icon: "wallpaper" },
    { value: "erase", label: "Erase", icon: "erase" },
    { value: "draw", label: "Draw", icon: "brush" },
    { value: "brightness", label: "Brightness", icon: "brightness_6" },
    { value: "contrast", label: "Contrast", icon: "contrast" },
    { value: "recolor", label: "Recoloring", icon: "palette" },
    { value: "effects", label: "Artistic Effects", icon: "auto_awesome" },
    { value: "transparency", label: "Transparency", icon: "opacity" },
    { value: "resize", label: "Resize", icon: "photo_size_select_large" }
];

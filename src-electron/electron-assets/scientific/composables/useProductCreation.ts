import type { Ref, ComputedRef } from "vue";
import type { ImageInfo } from "../../../../src/types/image";
import type { ImageWindow } from "../../../../src/types/image-window";
import type { FormationProduct } from "../../../../src/types/formation";
import type {
    ProductCreationCapabilities,
    ProductCreationAPI
} from "../types/processing";
import { formationSettings, siddSettings } from "./useProcessingSettings";

/** Host services required by the scientific creation workflows. */
interface ProductCreationContext {
    windows: Ref<ImageWindow[]>;

    activeWidget: ComputedRef<ImageWindow | undefined>;

    add: (image: ImageInfo, loading?: boolean) => number;

    complete: (id: number, image: ImageInfo) => void;

    fail: (id: number, message: string) => void;

    diagnosticProduct: (widget: ImageWindow) => FormationProduct | undefined;

    onError: (message: string) => void;
}

/** Plugin-owned creation workflows; the community shell does not import or expose them. */
export function useProductCreation(context: ProductCreationContext) {
    const { activeWidget, add, complete, fail, diagnosticProduct, onError } =
        context;
    /**
     * Open a loading widget and form a persistent SICD from the active CPHD
     * using saved settings.
     */
    async function formSicd() {
        const widget = activeWidget.value;

        if (
            !widget ||
            widget.loading ||
            widget.graph ||
            !(widget.image as ImageInfo & ProductCreationCapabilities)
                .supportsFormSicd
        ) {
            return;
        }

        const source = widget.image;
        const id = add(
            {
                name: `${source.name} — forming SICD`,
                path: "",
                pluginId: "",
                pluginName: "SICD"
            },
            true
        );

        try {
            const result = await (
                window.images as unknown as ProductCreationAPI
            ).formSicd(source.path, source.pluginId, {
                ...formationSettings.value
            });

            complete(id, result);
        } catch (cause) {
            const message =
                cause instanceof Error ? cause.message : String(cause);

            fail(id, message);
            onError(message);
        }
    }

    /**
     * Open a loading widget and derive a persistent SIDD from the active
     * source SICD.
     */
    async function createSidd() {
        const widget = activeWidget.value;

        if (
            !widget ||
            widget.loading ||
            widget.graph ||
            diagnosticProduct(widget) ||
            !(widget.image as ImageInfo & ProductCreationCapabilities)
                .supportsCreateSidd
        ) {
            return;
        }

        const source = widget.image;
        const id = add(
            {
                name: `${source.name} — creating SIDD`,
                path: "",
                pluginId: "",
                pluginName: "SIDD"
            },
            true
        );

        try {
            const result = await (
                window.images as unknown as ProductCreationAPI
            ).createSidd(source.path, source.pluginId, {
                ...siddSettings.value
            });

            complete(id, result);
        } catch (cause) {
            const message =
                cause instanceof Error ? cause.message : String(cause);

            fail(id, message);
            onError(message);
        }
    }

    return { formSicd, createSidd };
}

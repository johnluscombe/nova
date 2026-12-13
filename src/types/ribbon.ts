import type {
    PluginRibbon,
    RibbonButton,
    RibbonTab,
    RibbonActionImage
} from "@nova/plugin-sdk";

/**
 * Validate plugin tab, group, and action definitions, rejecting duplicate
 * identifiers.
 *
 * @param value - Untrusted or current value to validate or transform.
 * @returns Validated plugin tab, group, and action definitions, rejecting
 * duplicate identifiers.
 */
export function validateRibbon(value: unknown): PluginRibbon {
    const ribbon = value as PluginRibbon;

    /**
     * Check a ribbon identifier against the supported lowercase naming
     * convention.
     *
     * @param value - Untrusted or current value to validate or transform.
     * @returns Validation result for a ribbon identifier against the supported
     * lowercase naming convention.
     */
    const identifier = (value: unknown) =>
        typeof value === "string" && /^[a-z][a-z0-9-]*$/.test(value);

    /**
     * Require a nonempty, bounded ribbon label.
     *
     * @param value - Untrusted or current value to validate or transform.
     * @returns Require a nonempty, bounded ribbon label.
     */
    const label = (value: unknown) =>
        typeof value === "string" && !!value.trim() && value.length <= 100;

    if (!ribbon || !Array.isArray(ribbon.tabs) || ribbon.tabs.length > 20) {
        throw new Error("Invalid ribbon tabs.");
    }

    const tabs = new Set<string>();
    const actions = new Set<string>();

    for (const tab of ribbon.tabs) {
        if (
            !tab ||
            !identifier(tab.id) ||
            !label(tab.label) ||
            (tab.contextual !== undefined &&
                typeof tab.contextual !== "boolean") ||
            tabs.has(tab.id) ||
            !Array.isArray(tab.groups) ||
            tab.groups.length > 30
        ) {
            throw new Error("Invalid or duplicate ribbon tab.");
        }

        tabs.add(tab.id);

        const groups = new Set<string>();

        for (const group of tab.groups) {
            if (
                !group ||
                !identifier(group.id) ||
                !label(group.label) ||
                groups.has(group.id) ||
                !Array.isArray(group.buttons) ||
                group.buttons.length > 50
            ) {
                throw new Error("Invalid or duplicate ribbon group.");
            }

            groups.add(group.id);

            for (const button of group.buttons) {
                if (
                    !button ||
                    !identifier(button.id) ||
                    !label(button.label) ||
                    actions.has(button.id) ||
                    (button.icon !== undefined &&
                        (typeof button.icon !== "string" ||
                            !/^[a-z0-9_]+$/.test(button.icon))) ||
                    (button.requiresProcessingChain !== undefined &&
                        typeof button.requiresProcessingChain !== "boolean") ||
                    (button.progress !== undefined &&
                        typeof button.progress !== "boolean") ||
                    (button.requiresWorkspace !== undefined &&
                        typeof button.requiresWorkspace !== "boolean") ||
                    (button.sourceProductTypes !== undefined &&
                        (!Array.isArray(button.sourceProductTypes) ||
                            !button.sourceProductTypes.length ||
                            button.sourceProductTypes.length > 30 ||
                            button.sourceProductTypes.some(
                                type =>
                                    typeof type !== "string" ||
                                    !/^[a-z][a-z0-9-]{0,79}$/.test(type)
                            ))) ||
                    (button.sourcePlugins !== undefined &&
                        (!Array.isArray(button.sourcePlugins) ||
                            !button.sourcePlugins.length ||
                            button.sourcePlugins.length > 30 ||
                            button.sourcePlugins.some(
                                id =>
                                    typeof id !== "string" ||
                                    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id)
                            )))
                ) {
                    throw new Error("Invalid or duplicate ribbon button.");
                }

                actions.add(button.id);
            }
        }
    }

    return ribbon;
}

/**
 * Match source restrictions independently of temporary operation state.
 *
 * @param button - Declared action to evaluate.
 * @param image - Active, ready image source, if any.
 * @param hasProcessingChain - Whether that image has recorded history.
 * @returns Whether all declared source restrictions match.
 */
export function ribbonButtonMatchesImage(
    button: RibbonButton,
    image: RibbonActionImage | null | undefined,
    hasProcessingChain: boolean
): boolean {
    return (
        (!button.sourcePlugins ||
            (!!image && button.sourcePlugins.includes(image.pluginId))) &&
        (!button.sourceProductTypes ||
            (!!image?.productType &&
                button.sourceProductTypes.includes(image.productType))) &&
        (!button.requiresProcessingChain || hasProcessingChain)
    );
}

/**
 * Keep contextual tabs visible only for an applicable active source.
 *
 * @param tab - Manifest tab whose visibility is being evaluated.
 * @param image - Active, ready image source, if any.
 * @param hasProcessingChain - Whether that image has recorded history.
 * @returns Whether the tab belongs in the current ribbon.
 */
export function ribbonTabMatchesImage(
    tab: RibbonTab,
    image: RibbonActionImage | null | undefined,
    hasProcessingChain: boolean
): boolean {
    if (!tab.contextual) {
        return true;
    }
    return (
        !!image &&
        tab.groups.some(group =>
            group.buttons.some(
                button =>
                    (button.sourcePlugins ||
                        button.sourceProductTypes ||
                        button.requiresProcessingChain) &&
                    ribbonButtonMatchesImage(button, image, hasProcessingChain)
            )
        )
    );
}

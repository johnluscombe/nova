import { ref } from "vue";
import {
    defaultFormationSettings,
    validateFormationSettings,
    type FormationSettings
} from "../types/formation";
import {
    defaultSiddSettings,
    validateSiddSettings,
    type SiddSettings
} from "../types/sidd";
export { defaultFormationSettings, defaultSiddSettings };

const formationStorageKey = "nova.settings.formation";

/**
 * Load validated CPHD formation preferences or return independent default
 * settings.
 */
function loadFormationSettings(): FormationSettings {
    try {
        const saved = localStorage.getItem(formationStorageKey);

        return saved
            ? validateFormationSettings(JSON.parse(saved))
            : { ...defaultFormationSettings };
    } catch {
        return { ...defaultFormationSettings };
    }
}

export const formationSettings = ref(loadFormationSettings());

/**
 * Persist validated formation preferences and update the shared reactive
 * settings.
 */
export function saveFormationSettings(value: FormationSettings): void {
    const settings = validateFormationSettings(value);

    localStorage.setItem(formationStorageKey, JSON.stringify(settings));
    formationSettings.value = settings;
}

const siddStorageKey = "nova.settings.sidd";

/**
 * Load validated SIDD creation preferences or return independent defaults.
 */
function loadSiddSettings(): SiddSettings {
    try {
        const saved = localStorage.getItem(siddStorageKey);

        return saved
            ? validateSiddSettings(JSON.parse(saved))
            : { ...defaultSiddSettings };
    } catch {
        return { ...defaultSiddSettings };
    }
}

export const siddSettings = ref(loadSiddSettings());

/**
 * Persist validated SIDD preferences and update the shared reactive
 * settings.
 */
export function saveSiddSettings(value: SiddSettings): void {
    const settings = validateSiddSettings(value);

    localStorage.setItem(siddStorageKey, JSON.stringify(settings));
    siddSettings.value = settings;
}

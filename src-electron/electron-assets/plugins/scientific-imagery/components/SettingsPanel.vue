<template>
    <div>
        <q-card-section>
            <div class="text-subtitle1 q-mb-sm">CPHD image formation</div>
            <q-select
                v-model="formation.algorithm"
                outlined
                emit-value
                map-options
                :options="[
                    {
                        label: 'Backprojection (CPU)',
                        value: 'backprojection'
                    }
                ]"
                label="Algorithm" />
            <q-select
                v-model="formation.imageSize"
                outlined
                class="q-mt-md"
                :options="FORMATION_IMAGE_SIZES"
                label="Output size (square pixels)" />
            <q-input
                v-model.number="formation.pixelSpacing"
                outlined
                class="q-mt-md"
                type="number"
                min="0"
                :max="MAX_PIXEL_SPACING_METERS"
                step="any"
                label="Pixel spacing (m)"
                hint="0 chooses spacing from the sampled spatial bandwidth" />
            <q-input
                v-model.number="formation.maxVectors"
                outlined
                class="q-mt-md"
                type="number"
                :min="FORMATION_MIN_VECTORS"
                :max="FORMATION_MAX_VECTORS"
                label="Maximum aperture vectors"
                hint="Uses a contiguous aperture centered on the first channel" />
            <q-select
                v-model="formation.window"
                outlined
                emit-value
                map-options
                class="q-mt-md"
                :options="[
                    { label: 'Hann', value: 'hann' },
                    { label: 'Uniform', value: 'uniform' }
                ]"
                label="Window" />
            <p class="text-caption q-mt-md">
                Applies to the next Form SICD operation. Supports monostatic
                FX-domain CPHD 1.x. Output uses a local ground plane at the
                scene reference point; values are uncalibrated.
            </p>
        </q-card-section>
        <q-card-section>
            <div class="text-subtitle1 q-mb-sm">SICD to SIDD</div>
            <q-select
                v-model="sidd.version"
                outlined
                :options="SIDD_VERSIONS"
                label="SIDD version" />
            <q-select
                v-model="sidd.bitDepth"
                outlined
                class="q-mt-md"
                :options="SIDD_BIT_DEPTHS"
                label="SIDD bit depth" />
            <q-select
                v-model="sidd.contrast"
                outlined
                emit-value
                map-options
                class="q-mt-md"
                :options="[
                    { label: 'Density (SAR)', value: 'density' },
                    { label: 'Linear amplitude', value: 'linear' },
                    { label: 'Logarithmic amplitude', value: 'logarithmic' }
                ]"
                label="SIDD contrast" />
            <q-select
                v-model="sidd.interpolation"
                outlined
                emit-value
                map-options
                class="q-mt-md"
                :options="[
                    { label: 'Nearest neighbor', value: 'nearest' },
                    { label: 'Bilinear', value: 'bilinear' }
                ]"
                label="SIDD interpolation" />
            <q-input
                v-model.number="sidd.pixelSpacing"
                outlined
                class="q-mt-md"
                type="number"
                min="0"
                :max="MAX_PIXEL_SPACING_METERS"
                step="any"
                label="SIDD pixel spacing (m)"
                hint="0 automatically fits the full scene within output size limits" />
            <p class="text-caption q-mt-md">
                Applies to the next Create SIDD operation. Creates a monochrome
                detected image on a ground plane, up to 16 megapixels. Does not
                add radiometric calibration or terrain correction.
            </p>
        </q-card-section>
    </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { validateFormationSettings } from "../../../../../src/types/formation";
import { validateSiddSettings } from "../../../../../src/types/sidd";
import {
    formationSettings,
    defaultFormationSettings,
    saveFormationSettings,
    siddSettings,
    defaultSiddSettings,
    saveSiddSettings
} from "../../../../../src/composables/useSettings";

// Keep processing choices aligned with the Python worker's validation policies.
const FORMATION_IMAGE_SIZES = [64, 128, 256, 512];

const FORMATION_MIN_VECTORS = 8;

const FORMATION_MAX_VECTORS = 4096;

const MAX_PIXEL_SPACING_METERS = 1000;

const SIDD_VERSIONS = [2, 3];

const SIDD_BIT_DEPTHS = [8, 16];

const formation = ref({ ...formationSettings.value });
const sidd = ref({ ...siddSettings.value });

/** Validate both scientific processing groups before any preferences are saved. */
function validate() {
    validateFormationSettings(formation.value);
    validateSiddSettings(sidd.value);
}

/** Persist the plugin's processing preferences. */
function save() {
    validate();
    saveFormationSettings(formation.value);
    saveSiddSettings(sidd.value);
}

/** Reset only this plugin's draft settings. */
function reset() {
    formation.value = { ...defaultFormationSettings };
    sidd.value = { ...defaultSiddSettings };
}

defineExpose({ validate, save, reset });
</script>

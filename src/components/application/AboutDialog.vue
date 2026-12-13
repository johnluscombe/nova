<template>
    <q-dialog v-model="open">
        <q-card
            class="nova-dialog-card about-dialog"
            role="dialog"
            aria-label="About Nova Imagery">
            <q-card-section class="row items-center no-wrap q-gutter-md">
                <img :src="logo" alt="" width="64" height="64" />
                <div>
                    <h1 class="text-h5 q-ma-none">Nova Imagery</h1>
                    <div class="text-caption text-grey-7">
                        Version {{ version }}
                    </div>
                </div>
            </q-card-section>
            <q-card-section class="nova-dialog-body q-pt-none">
                <p class="q-mb-none">
                    A workspace for viewing and analyzing radar imagery.
                </p>
            </q-card-section>
            <q-card-actions align="right">
                <q-btn
                    flat
                    no-caps
                    color="primary"
                    label="Close"
                    @click="open = false" />
            </q-card-actions>
        </q-card>
    </q-dialog>
</template>

<script setup lang="ts">
import { version } from "../../../package.json";

const open = defineModel<boolean>({ default: false });

const logo = `${import.meta.env.BASE_URL}icons/nova-128.png`;
</script>

<style scoped>
.about-dialog {
    width: 400px;
    max-width: calc(100vw - 48px);
}
</style>

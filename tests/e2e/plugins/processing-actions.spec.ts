import { test, expect } from "../support/fixtures";
import { createWorkspace } from "../support/helpers";

const thumbnail =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR1cAAAAASUVORK5CYII=";
const buttons = [
    {
        id: "run",
        label: "Generate test products",
        progress: true,
        requiresWorkspace: true
    },
    {
        id: "slow",
        label: "Cancellable test processing",
        progress: true,
        requiresWorkspace: true
    },
    {
        id: "history",
        label: "Test processing history",
        requiresProcessingChain: true
    }
];
test.use({
    ngaReader: false,
    nasaReader: false,
    nisarReader: false,
    capellaReader: false,
    pluginFiles: {
        "pipeline/plugin.json": JSON.stringify({
            apiVersion: 1,
            id: "test.pipeline",
            name: "Pipeline test reader",
            main: "index.ts",
            extensions: ["demo"],
            ribbon: {
                tabs: [
                    {
                        id: "pipeline",
                        label: "Test Pipeline",
                        groups: [
                            { id: "processing", label: "Processing", buttons }
                        ]
                    }
                ]
            }
        }),
        "pipeline/index.ts": `import {writeFile, access} from 'node:fs/promises'; import path from 'node:path';
const preview = ${JSON.stringify(thumbnail)};
export default {
 async open(file) { await access(file); return {width: 1, height: 1, previewDataUrl: preview}; },
 async executeRibbonAction(id, context) {
  if (id === 'history') return {processingChain: context.processingChain};
  context.operation.report({percent: 25, message: 'Preparing test products'});
  if (id === 'slow') {
   await new Promise(resolve => { if (context.operation.signal.aborted) resolve(); else context.operation.signal.addEventListener('abort', resolve, {once:true}); });
   return {cancelled: true};
  }
  await new Promise(resolve => setTimeout(resolve, 500));
  const final = await context.products.allocate('second.demo');
  const paths = [path.join(path.dirname(final), 'first.demo'), final];
  await Promise.all(paths.map(file => writeFile(file, 'test product')));
  return {message: 'Test processing complete', outputFiles: [paths[1]], processingChain: {title: 'Test chain', products: paths.map((file, index) => ({id: 'stage-' + index, title: 'Stage ' + (index+1), path: file, previewDataUrl: preview}))}};
 }
};`
    }
});

test("plugin progress, generated products and persistent processing slides work together", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    await createWorkspace(application, page, profile);
    await page.getByRole("tab", { name: "Test Pipeline", exact: true }).click();
    await page
        .getByRole("button", { name: "Generate test products", exact: true })
        .click();
    const progress = page.getByRole("dialog", {
        name: "Processing progress",
        exact: true
    });
    await expect(progress).toContainText("Preparing test products");
    await expect(progress).toContainText("25%");
    await expect(progress).toHaveCount(0, { timeout: 30000 });
    await page.getByRole("button", { name: "OK", exact: true }).click();
    const slides = page.getByRole("complementary", {
        name: "Processing chain",
        exact: true
    });
    await expect(slides).toBeVisible();
    await expect(
        page.getByRole("article", { name: "second.demo", exact: true })
    ).toBeVisible();

    // Opening a stage creates a new window; selecting it again focuses that window.
    await slides
        .getByRole("button", { name: "1. Stage 1", exact: true })
        .click();
    await expect(
        page.getByRole("article", { name: "first.demo", exact: true })
    ).toBeVisible();
    await slides
        .getByRole("button", { name: "1. Stage 1", exact: true })
        .click();
    await expect(page.getByRole("article")).toHaveCount(2);
    await slides
        .getByRole("button", { name: "Close processing chain", exact: true })
        .click();
    await expect(slides).toHaveCount(0);
    await page.getByRole("tab", { name: "Test Pipeline", exact: true }).click();
    await page
        .getByRole("button", { name: "Test processing history", exact: true })
        .click();
    await expect(slides).toBeVisible();
});

test("a plugin operation can be cancelled while its progress dialog is open", async ({
    application,
    profile
}) => {
    const page = await application.firstWindow();
    await createWorkspace(application, page, profile);
    await page.getByRole("tab", { name: "Test Pipeline", exact: true }).click();
    await page
        .getByRole("button", {
            name: "Cancellable test processing",
            exact: true
        })
        .click();
    const progress = page.getByRole("dialog", {
        name: "Processing progress",
        exact: true
    });
    await expect(progress).toContainText("Preparing test products");
    await progress.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(progress).toHaveCount(0);
    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
});

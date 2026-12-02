import { test, expect } from "../support/fixtures";

test("integration profile loads bundled readers and separately installed reader plugins", async ({
    application
}) => {
    const page = await application.firstWindow();
    const status = await page.evaluate(() => window.images!.plugins());

    expect(status.errors).toEqual([]);
    expect(status.plugins.map(plugin => plugin.id).sort()).toEqual([
        "nova.capella-reader",
        "nova.nasa-airborne-sar-reader",
        "nova.nga-imagery-reader",
        "nova.nisar-reader",
        "nova.raster",
        "nova.vector",
        "nova.video"
    ]);
});

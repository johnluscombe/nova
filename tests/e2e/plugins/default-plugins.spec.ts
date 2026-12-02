import { test, expect } from "../support/fixtures";

test("default distribution includes NISAR and the supported built-in image families", async ({
    application
}) => {
    const page = await application.firstWindow();
    const status = await page.evaluate(() => window.images!.plugins());

    expect(status.errors).toEqual([]);
    expect(status.plugins.map(plugin => plugin.id).sort()).toEqual([
        "nova.capella",
        "nova.nga-imagery-reader",
        "nova.nga-imagery-reader",
        "nova.nisar",
        "nova.raster",
        "nova.nga-imagery-reader",
        "nova.nga-imagery-reader",
        "nova.uavsar",
        "nova.vector",
        "nova.video"
    ]);
});

import { test, expect } from "../support/fixtures";

test("default distribution includes NISAR and the supported built-in image families", async ({
    application
}) => {
    const page = await application.firstWindow();
    const status = await page.evaluate(() => window.images!.plugins());

    expect(status.errors).toEqual([]);
    expect(status.plugins.map(plugin => plugin.id).sort()).toEqual([
        "nova.capella",
        "nova.cphd",
        "nova.crsd",
        "nova.nisar",
        "nova.raster",
        "nova.sicd",
        "nova.sidd",
        "nova.uavsar",
        "nova.vector",
        "nova.video"
    ]);
});

import { test, expect } from "../support/fixtures";

// Exercise the shipped application with no optional family installed in its profile.
test.use({ optionalPlugins: false });

test("default distribution ships US families and generic imagery only", async ({
    application
}) => {
    const page = await application.firstWindow();
    const status = await page.evaluate(() => window.images!.plugins());

    expect(status.errors).toEqual([]);
    expect(status.plugins.map(plugin => plugin.id).sort()).toEqual([
        "nova.capella",
        "nova.cphd",
        "nova.crsd",
        "nova.raster",
        "nova.sicd",
        "nova.sidd",
        "nova.uavsar",
        "nova.vector",
        "nova.video"
    ]);
});

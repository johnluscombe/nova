import { test, expect } from "../support/fixtures";

// Production profiles do not install the optional reader used by other suites.
test.use({ ngaReader: false });

test("bundled readers exclude NGA formats until their plugin is installed", async ({
    application
}) => {
    const page = await application.firstWindow();
    const status = await page.evaluate(() => window.images!.plugins());
    expect(status.errors).toEqual([]);
    expect(status.plugins.map(plugin => plugin.id).sort()).toEqual([
        "nova.capella",
        "nova.nisar",
        "nova.raster",
        "nova.uavsar",
        "nova.vector",
        "nova.video"
    ]);
    expect(status.plugins.flatMap(plugin => plugin.extensions)).not.toEqual(
        expect.arrayContaining(["sicd", "sidd", "cphd", "crsd"])
    );
});

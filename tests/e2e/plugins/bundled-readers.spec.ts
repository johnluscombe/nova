import { test, expect } from "../support/fixtures";

// Production profiles do not install the optional reader used by other suites.
test.use({
    ngaReader: false,
    nasaReader: false,
    nisarReader: false,
    capellaReader: false
});

test("bundled readers exclude optional scientific formats until their plugins are installed", async ({
    application
}) => {
    const page = await application.firstWindow();
    const status = await page.evaluate(() => window.images!.plugins());
    expect(status.errors).toEqual([]);
    expect(status.plugins.map(plugin => plugin.id).sort()).toEqual([
        "nova.raster",
        "nova.vector",
        "nova.video"
    ]);
    for (const extension of [
        "sicd",
        "sidd",
        "cphd",
        "crsd",
        "h5",
        "hdf5",
        "hdf",
        "ann",
        "slc",
        "mlc",
        "grd"
    ]) {
        expect(
            status.plugins.flatMap(plugin => plugin.extensions)
        ).not.toContain(extension);
    }
});

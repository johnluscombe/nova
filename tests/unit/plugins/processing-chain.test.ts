import { test, expect } from "vitest";
import { validateProcessingChain } from "../../../src/types/processing-chain";

test("processing chains reject duplicate stages, unsafe previews, and relative product paths", () => {
    const product = {
        id: "input",
        title: "Input",
        path: "/working/input.png",
        previewDataUrl: "data:image/png;base64,AA=="
    };
    const chain = { title: "Processing run", products: [product] };
    expect(validateProcessingChain(chain)).toEqual(chain);
    for (const value of [
        null,
        {},
        { ...chain, products: [] },
        { ...chain, products: [product, product] },
        { ...chain, products: [{ ...product, path: "relative.png" }] },
        {
            ...chain,
            products: [
                { ...product, previewDataUrl: "data:image/svg+xml,<svg/>" }
            ]
        },
        {
            ...chain,
            products: [
                {
                    ...product,
                    previewDataUrl:
                        "data:image/png;base64," + "A".repeat(512_000)
                }
            ]
        }
    ]) {
        expect(() => validateProcessingChain(value)).toThrow(
            /processing chain/
        );
    }
});

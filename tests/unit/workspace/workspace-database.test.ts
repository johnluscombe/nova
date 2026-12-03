import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sqliteTable, blob, text } from "drizzle-orm/sqlite-core";
import { schema } from "../../../src-electron/workspace-schema.ts";
import { WorkspaceDatabase } from "../../../src-electron/workspace-database.ts";

test("workspace files use .nova and reject other extensions", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-extension-"));
    const workspace = new WorkspaceDatabase();
    try {
        const file = path.join(directory, "Study.NOVA");
        await workspace.createFile(file);
        await workspace.open(file);
        assert.equal(workspace.current?.path, file);
        const invalid = path.join(directory, "Study.sqlite");
        await assert.rejects(workspace.open(invalid), /Choose a \.nova file/);
        await assert.rejects(workspace.save(invalid), /Choose a \.nova file/);
        assert.equal(workspace.current?.path, file);
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test("opens workspaces, pages records, preserves large integers, and rejects invalid files", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-workspace-"));
    const file = path.join(directory, "test.nova");
    const workspace = new WorkspaceDatabase();

    // Register a predefined test schema without adding placeholder production tables.
    (
        schema as typeof schema & { records?: ReturnType<typeof sqliteTable> }
    ).records = sqliteTable('odd"table', {
        id: blob("id", { mode: "bigint" }),
        data: blob("data", { mode: "buffer" }),
        value: text("value")
    });

    try {
        const fixture = new DatabaseSync(file);

        fixture.exec(
            'CREATE TABLE "odd""table" (id BLOB, data BLOB, value TEXT)'
        );

        const insert = fixture.prepare(
            'INSERT INTO "odd""table" VALUES (?, ?, ?)'
        );

        for (let i = 0; i < 101; i++) {
            insert.run(
                new TextEncoder().encode("9223372036854775807"),
                new Uint8Array([1, 2]),
                null
            );
        }

        fixture.exec("CREATE TABLE undeclared (id INTEGER)");
        fixture.close();
        assert.deepEqual((await workspace.open(file)).tables, ['odd"table']);

        const first = workspace.readTable('odd"table', 0);

        assert.equal(first.rows.length, 100);
        assert.equal(first.hasMore, true);
        assert.deepEqual(first.rows[0], {
            id: "9223372036854775807",
            data: "[BLOB: 2 bytes]",
            value: null
        });
        assert.equal(workspace.readTable('odd"table', 100).hasMore, false);
        assert.throws(() => workspace.readTable("unknown", 0));
        assert.throws(() => workspace.readTable('odd"table', -1));
        await assert.rejects(
            workspace.open(path.join(directory, "missing.nova"))
        );

        const invalid = path.join(directory, "invalid.nova");

        writeFileSync(invalid, "This is not SQLite");
        await assert.rejects(workspace.open(invalid));
        assert.equal(workspace.readTable('odd"table', 0).rows.length, 100);
        await assert.rejects(workspace.open(path.join(directory, "test.txt")));
        workspace.close();
        assert.throws(() => workspace.readTable('odd"table', 0));
    } finally {
        workspace.close();
        delete (
            schema as typeof schema & {
                records?: ReturnType<typeof sqliteTable>;
            }
        ).records;
        rmSync(directory, { recursive: true, force: true });
    }
});

test("opens an empty workspace with an empty predefined schema", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-empty-workspace-"));
    const file = path.join(directory, "empty.nova");
    const workspace = new WorkspaceDatabase();

    try {
        new DatabaseSync(file).close();
        assert.deepEqual(await workspace.open(file), {
            name: "empty.nova",
            path: file,
            tables: []
        });
        assert.throws(() => workspace.readTable("unknown", 0));
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test("creates, saves, overwrites, and reopens an empty workspace", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-save-"));
    const file = path.join(directory, "new.nova");
    const workspace = new WorkspaceDatabase();

    try {
        assert.deepEqual(workspace.create(), {
            name: "Untitled workspace",
            path: null,
            tables: []
        });
        await assert.rejects(
            workspace.save(path.join(directory, "missing", "fail.nova"))
        );
        assert.equal(workspace.current!.path, null);
        await assert.rejects(workspace.save(path.join(directory, "wrong.txt")));

        const saved = await workspace.save(file);

        assert.equal(saved.path, file);
        assert.equal(saved.name, "new.nova");
        await workspace.save(file);
        workspace.close();
        assert.deepEqual(await workspace.open(file), saved);
        workspace.close();
        await assert.rejects(workspace.save(file));
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test("saving an opened workspace preserves undeclared tables", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-copy-"));
    const source = path.join(directory, "source.nova");
    const destination = path.join(directory, "copy.nova");
    const workspace = new WorkspaceDatabase();

    try {
        const fixture = new DatabaseSync(source);

        fixture.exec(
            "CREATE TABLE retained (value TEXT); INSERT INTO retained VALUES ('keep me')"
        );
        fixture.close();
        await workspace.open(source);
        await workspace.save(destination);
        await workspace.save(destination);

        const copy = new DatabaseSync(destination, { readOnly: true });

        try {
            assert.equal(
                copy.prepare("SELECT value FROM retained").get()!.value,
                "keep me"
            );
        } finally {
            copy.close();
        }
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test("file-backed creation opens only after persistence and preserves the current workspace on failure", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-create-"));
    const workspace = new WorkspaceDatabase();

    try {
        const file = path.join(directory, "new.nova");
        const info = await workspace.createFile(file);

        assert.equal(info.path, file);

        const reopened = new WorkspaceDatabase();

        try {
            assert.deepEqual(await reopened.open(file), info);
        } finally {
            reopened.close();
        }

        await assert.rejects(
            workspace.createFile(path.join(directory, "missing", "fail.nova"))
        );
        assert.deepEqual(workspace.current, info);
        await assert.rejects(
            workspace.createFile(path.join(directory, "wrong.txt"))
        );
        assert.deepEqual(workspace.current, info);
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test("autosaved workspace round-trips all window states and removes closed windows", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-workspace-"));
    const workspace = new WorkspaceDatabase();
    const file = path.join(directory, "layout.nova");
    const windows = [
        {
            id: 1,
            path: "/images/a.png",
            pluginId: "nova.raster",
            rect: { x: 14, y: 25, width: 500, height: 300 },
            minimized: false,
            maximized: true,
            z: 4
        },
        {
            id: 2,
            path: "/images/b.svg",
            pluginId: "nova.vector",
            rect: { x: 80, y: 90, width: 400, height: 200 },
            minimized: true,
            maximized: false,
            z: 3
        }
    ];

    try {
        await workspace.createFile(file);
        assert.deepEqual(workspace.readWorkspace(), []);
        await workspace.saveWorkspace(windows);
        workspace.close();
        await workspace.open(file);
        assert.deepEqual(workspace.readWorkspace(), windows);
        await assert.rejects(
            workspace.saveWorkspace([
                {
                    ...windows[0],
                    rect: { x: -1, y: 0, width: 100, height: 100 }
                }
            ])
        );
        assert.deepEqual(workspace.readWorkspace(), windows);
        await workspace.saveWorkspace(windows.slice(0, 1));
        workspace.close();
        await workspace.open(file);
        assert.deepEqual(workspace.readWorkspace(), windows.slice(0, 1));
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test("corrupt saved layout does not replace an already open workspace", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-corrupt-layout-"));
    const workspace = new WorkspaceDatabase();

    try {
        const good = await workspace.createFile(
            path.join(directory, "good.nova")
        );
        const broken = path.join(directory, "broken.nova");
        const fixture = new DatabaseSync(broken);

        fixture.exec(
            "CREATE TABLE nova_workspace (id TEXT PRIMARY KEY, windows TEXT NOT NULL); INSERT INTO nova_workspace VALUES ('workspace', 'invalid JSON')"
        );
        fixture.close();
        await assert.rejects(workspace.open(broken));
        assert.deepEqual(workspace.current, good);
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

test("workspace operations require an open persisted workspace", async () => {
    const workspace = new WorkspaceDatabase();

    assert.throws(() => workspace.readWorkspace(), /Open a workspace first/);
    await assert.rejects(workspace.saveWorkspace([]), /Open a workspace first/);
    workspace.close();
});

test("untitled layouts survive recovery copies without acquiring a permanent filename", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "nova-untitled-"));
    const recovery = path.join(directory, "recovery.nova");
    const permanent = path.join(directory, "study.nova");
    const workspace = new WorkspaceDatabase();
    const windows = [
        {
            id: 1,
            path: "/image.png",
            pluginId: "nova.raster",
            rect: { x: 10, y: 20, width: 400, height: 300 },
            minimized: false,
            maximized: false,
            z: 1
        }
    ];
    try {
        await workspace.createUntitled(recovery);
        await workspace.saveWorkspace(windows);
        await workspace.saveCopy(recovery);
        assert.equal(workspace.current?.path, null);
        workspace.close();
        await workspace.open(recovery, true);
        assert.equal(workspace.current?.name, "Untitled workspace");
        assert.equal(workspace.current?.path, null);
        assert.deepEqual(workspace.readWorkspace(), windows);
        await assert.rejects(
            workspace.createUntitled(
                path.join(directory, "missing", "recovery.nova")
            )
        );
        assert.deepEqual(workspace.readWorkspace(), windows);
        await workspace.save(permanent);
        assert.equal(workspace.current?.path, permanent);
        await workspace.saveWorkspace([]);
        workspace.close();
        await workspace.open(permanent);
        assert.deepEqual(workspace.readWorkspace(), []);
    } finally {
        workspace.close();
        rmSync(directory, { recursive: true, force: true });
    }
});

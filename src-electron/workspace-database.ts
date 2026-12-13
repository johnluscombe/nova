import { mkdtempSync, rmSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { getTableColumns, getTableName } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-sqlite";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type {
    WorkspaceInfo,
    WorkspaceRows
} from "../src/types/workspace-document";
import {
    validateWorkspace,
    type SavedImageWindow
} from "../src/types/workspace.ts";
import { workspaceState } from "./workspace-schema.ts";
import { getWorkspaceTables } from "./workspace-schema.ts";

// SQLite's built-in catalog is used only to validate files, not discover app tables.
const sqliteCatalog = sqliteTable("sqlite_schema", { name: text("name") });

/**
 * Bind the workspace schema helpers to an existing SQLite connection.
 *
 * @param client - Renderer or service client owning the request.
 * @returns Bind the workspace schema helpers to an existing SQLite connection.
 */
const connect = (client: DatabaseSync) => drizzle({ client });

/**
 * Ensure the workspace table exists in a new or migrated workspace
 * database.
 *
 * @param client - Renderer or service client owning the request.
 */
function migrate(client: DatabaseSync) {
    client.exec(
        "CREATE TABLE IF NOT EXISTS nova_workspace (id TEXT PRIMARY KEY, windows TEXT NOT NULL)"
    );
}

/**
 * Own a writable workspace copy and publish explicit saves to its SQLite file.
 */
export class WorkspaceDatabase {
    private database: ReturnType<typeof connect> | undefined;

    private workingDirectory: string | undefined;
    private info: WorkspaceInfo | undefined;

    /**
     * Return a detached description of the open workspace, or undefined
     * when none is open.
     *
     * @returns A detached description of the open workspace, or undefined when
     * none is open.
     */
    get current(): WorkspaceInfo | undefined {
        if (this.info) {
            return { ...this.info, tables: [...this.info.tables] };
        }
        return undefined;
    }

    /**
     * Replace the current working database with a new, unsaved in-memory
     * workspace.
     *
     * @returns Replace the current working database with a new, unsaved
     * in-memory workspace.
     */
    create(): WorkspaceInfo {
        const client = new DatabaseSync(":memory:");

        migrate(client);

        const database = connect(client);

        this.close();
        this.database = database;
        this.info = { name: "Untitled workspace", path: null, tables: [] };

        return this.current!;
    }

    /**
     * Create and save a workspace before replacing the current database
     * connection.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @returns And save a workspace before replacing the current database
     * connection.
     */
    async createFile(filePath: string): Promise<WorkspaceInfo> {
        const candidate = new WorkspaceDatabase();

        try {
            candidate.create();

            const info = await candidate.save(filePath);

            this.close();
            this.database = candidate.database;
            this.info = info;
            candidate.database = undefined;

            return this.current!;
        } finally {
            candidate.close();
        }
    }

    /**
     * Validate a workspace and switch to an isolated writable working copy.
     *
     * The existing connection is retained until the new copy and persisted
     * workspace validate. The source file is opened read-only and is changed
     * only by a later save. Untitled recovery copies retain no user-facing
     * path.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     * @param untitled - Whether the workspace has no saved destination yet.
     * @returns Validated a workspace and switch to an isolated writable
     * working copy.
     */
    async open(filePath: string, untitled = false): Promise<WorkspaceInfo> {
        if (path.extname(filePath).toLowerCase() !== ".nova") {
            throw new Error("Choose a .nova file.");
        }

        const source = new DatabaseSync(filePath, {
            readOnly: true,
            enableDoubleQuotedStringLiterals: false,
            allowExtension: false
        });
        let directory: string | undefined;
        let candidate: DatabaseSync | undefined;

        try {
            connect(source).select().from(sqliteCatalog).limit(1).all();
            directory = mkdtempSync(path.join(tmpdir(), "nova-working-"));

            const workingPath = path.join(directory, "working.sqlite");

            await backup(source, workingPath);
            candidate = new DatabaseSync(workingPath, {
                enableDoubleQuotedStringLiterals: false,
                allowExtension: false
            });
            migrate(candidate);

            const database = connect(candidate);
            const workspace = database.select().from(workspaceState).get();

            if (workspace) {
                validateWorkspace(JSON.parse(workspace.windows));
            }

            const tables = getWorkspaceTables().map(getTableName).sort();

            this.close();
            this.database = database;
            this.workingDirectory = directory;
            this.info = {
                name: untitled ? "Untitled workspace" : path.basename(filePath),
                path: untitled ? null : filePath,
                tables
            };

            return this.current!;
        } catch (error) {
            candidate?.close();

            if (directory) {
                rmSync(directory, { recursive: true, force: true });
            }

            throw error;
        } finally {
            source.close();
        }
    }

    /**
     * Back up the working database and atomically replace the requested
     * workspace.
     *
     * @param filePath - Destination with a .nova extension.
     * @returns Updated workspace information after the completed backup has
     * been published.
     * @throws Error when no workspace is open, the extension is invalid, or a
     * disk operation fails.
     */
    async save(filePath: string): Promise<WorkspaceInfo> {
        await this.saveCopy(filePath);
        this.info = {
            ...this.info!,
            name: path.basename(filePath),
            path: filePath
        };
        return this.current!;
    }

    /**
     * Publish an atomic recovery copy without assigning a user-facing
     * filename.
     *
     * @param filePath - Local source path; source data is not modified unless
     * explicitly stated.
     */
    async saveCopy(filePath: string): Promise<void> {
        if (!this.database || !this.info) {
            throw new Error("Open a workspace first.");
        }
        if (path.extname(filePath).toLowerCase() !== ".nova") {
            throw new Error("Choose a .nova file.");
        }
        const directory = mkdtempSync(
            path.join(path.dirname(filePath), ".nova-save-")
        );
        try {
            const stagedPath = path.join(directory, "saved.nova");
            await backup(this.database.$client, stagedPath);
            renameSync(stagedPath, filePath);
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    }

    /**
     * Start a recoverable untitled workspace only after its initial copy
     * succeeds.
     *
     * @param recoveryPath - Host-owned recovery copy used if the document
     * cannot be restored.
     * @returns Start a recoverable untitled workspace only after its initial
     * copy succeeds.
     */
    async createUntitled(recoveryPath: string): Promise<WorkspaceInfo> {
        const candidate = new WorkspaceDatabase();
        try {
            candidate.create();
            await candidate.saveCopy(recoveryPath);
            this.close();
            this.database = candidate.database;
            this.info = candidate.info;
            candidate.database = undefined;
            return this.current!;
        } finally {
            candidate.close();
        }
    }

    /**
     * Decode and validate persisted window state, returning an empty
     * workspace when none is stored.
     *
     * @returns Decoded and validate persisted window state, returning an empty
     * workspace when none is stored.
     */
    readWorkspace(): SavedImageWindow[] {
        if (!this.database) {
            throw new Error("Open a workspace first.");
        }

        const row = this.database.select().from(workspaceState).get();

        return row ? validateWorkspace(JSON.parse(row.windows)) : [];
    }

    /**
     * Update validated window state and autosave named workspaces. Untitled
     * recovery copies are published separately by the document controller.
     *
     * @param windows - Reactive image windows owned by the current workspace.
     */
    async saveWorkspace(windows: unknown): Promise<void> {
        if (!this.database || !this.info) {
            throw new Error("Open a workspace first.");
        }

        const checked = validateWorkspace(windows);

        this.database
            .insert(workspaceState)
            .values({ id: "workspace", windows: JSON.stringify(checked) })
            .onConflictDoUpdate({
                target: workspaceState.id,
                set: { windows: JSON.stringify(checked) }
            })
            .run();
        if (this.info.path) {
            await this.save(this.info.path);
        }
    }

    /**
     * Read a bounded page from a declared workspace table using a
     * nonnegative row offset.
     *
     * @param table - Table used by read table.
     * @param offset - Zero-based offset within the source or current
     * selection.
     * @returns A bounded page from a declared workspace table using a
     * nonnegative row offset.
     */
    readTable(table: string, offset: number): WorkspaceRows {
        if (!this.database) {
            throw new Error("Open a workspace first.");
        }

        const definition = getWorkspaceTables().find(
            definition => getTableName(definition) === table
        );

        if (!definition) {
            throw new Error("Unknown workspace table.");
        }

        if (!Number.isSafeInteger(offset) || offset < 0) {
            throw new Error("Invalid row offset.");
        }

        const records = this.database
            .select()
            .from(definition)
            .limit(101)
            .offset(offset)
            .all();

        return {
            columns: Object.keys(getTableColumns(definition)),
            rows: records.slice(0, 100).map(record =>
                Object.fromEntries(
                    Object.entries(record).map(([key, value]) => {
                        return [
                            key,
                            typeof value === "bigint"
                                ? value.toString()
                                : value instanceof Uint8Array
                                  ? `[BLOB: ${value.byteLength} bytes]`
                                  : value
                        ];
                    })
                )
            ),
            hasMore: records.length > 100
        };
    }

    /**
     * Close the working database and remove its temporary directory,
     * clearing current workspace state.
     */
    close(): void {
        this.database?.$client.close();
        this.database = undefined;
        this.info = undefined;

        if (this.workingDirectory) {
            rmSync(this.workingDirectory, { recursive: true, force: true });
            this.workingDirectory = undefined;
        }
    }
}

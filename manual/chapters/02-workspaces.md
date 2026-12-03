# Workspaces and saving

Understand automatic saving, session restoration, and source file references.

## Create, open, and close

Choose Home → Workspace → New to create a .nova file, or Open to load an existing one. Nova uses a SQLite workspace file to store workspace state. Close closes the workspace; it does not delete it.

Nova normally restores the last workspace at startup. Explicitly closing a workspace clears that startup preference. You can also drop a .nova file onto Nova to open it.

> **Keep in mind**
>
> Keep source files in a stable location. A workspace stores file references rather than embedding all of your original imagery. Moving or deleting a source can leave its saved window unavailable.

## What is saved automatically

Slice graphs and unfinished polygon drafts are temporary. Region statistics are recalculated from the source when restored. Application preferences, such as theme and default window size, are saved separately through Settings.

There is no separate Save Workspace button: workspace changes autosave. Home → Image → Save exports the active image and is a different operation. If Nova reports an autosave error, resolve it before changing workspaces or exiting.

- Image file and reader references, window positions and sizes, stacking order, and minimized or maximized states.
- Supported image scaling, color scales, closed polygon selections, attached metadata paths, and coordinate-source preferences.
- References to derived SICD, SIDD, and cropped products.

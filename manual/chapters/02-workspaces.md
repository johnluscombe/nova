# Workspaces and saving

Understand automatic saving, session restoration, and source file references.

## New, Open, and Save

Nova Imagery starts with an untitled workspace, ready for images and data. Choose Home → Workspace → Save (Ctrl/Cmd+S) to give the current workspace a name and location. Save uses that same .nova file afterward. New starts another empty untitled workspace without deleting the previous saved file; Open loads an existing .nova file.

Nova Imagery normally restores the last workspace at startup. Untitled layouts are kept in a private recovery copy in Nova Imagery’s application-data directory, separate from files you save explicitly. Before closing or replacing a populated untitled workspace, Nova Imagery offers Save Workspace, Discard, or Cancel. Cancelling the save picker also keeps the existing work open. Discarding on application exit clears recovery so that discarded work does not reappear. You can also drop a .nova file onto Nova Imagery to open it.

> **Keep in mind**
>
> Keep source files in a stable location. A workspace stores file references rather than embedding all of your original imagery. Moving or deleting a source can leave its saved window unavailable.

## What is saved automatically

Slice graphs and unfinished polygon drafts are temporary. Region statistics are recalculated from the source when restored. Application preferences, such as theme and default window size, are saved separately through Settings.

After the first workspace save, workspace changes autosave to your chosen file. Home → Image → Export exports the active image and is a different operation. If Nova Imagery reports an autosave error, resolve it before changing workspaces or exiting.

- Image file and reader references, window positions and sizes, stacking order, and minimized or maximized states.
- Supported image scaling, color scales, closed polygon selections, attached metadata paths, and coordinate-source preferences.
- References to derived SICD, SIDD, and cropped products.

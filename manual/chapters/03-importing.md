# Adding images and metadata

Import multiple files, ZIP archives, and JSON sidecars.

## Add images

You can also drag files onto Nova Imagery. A dropped workspace opens first, followed by any images in the same drop. Images dropped on their own open in the current workspace, including a fresh untitled workspace.

1. Start Nova Imagery, or choose New or Open if you want a different workspace.
2. Choose Home → Image → Add Image. Select one or more supported images, ZIP archives, or JSON files associated with your images.
3. Wait for each image window to finish loading. Errors are shown without discarding the other successfully opened images.

## ZIP archives

Nova Imagery extracts supported images and JSON metadata into its application-data imports folder. These extracted files remain available so the workspace can reopen them even after the original ZIP is moved.

Archives are limited to 10,000 entries and 50 GB of extracted content. Invalid paths and corrupt archives are rejected. Allow enough disk space for extracted files.

## JSON sidecars

A single selected JSON file is shared with all images in that import. With several JSON files, Nova Imagery uses filename and explicit image-reference matches. A sole JSON file in an image's directory can also be associated automatically. Unmatched metadata is reported for you to attach manually.

1. Activate the image you want to update.
2. Choose Active image tab → Data → Attach Metadata.
3. Select the JSON file or files. Inspect the expandable attached-file sections in Metadata.

> **Keep in mind**
>
> JSON attachments are limited to 5 MB each and 32 per image. Nova Imagery saves their paths with the workspace. A missing sidecar is shown as unavailable and does not prevent the image itself from opening.

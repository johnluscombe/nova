# Administrator classification policy

Nova Imagery can display an application-wide classification marking and optional product
markings. This is a machine-level startup configuration, separate from Settings,
workspaces, plugin parameters, and user preferences. Nova Imagery has no policy write API
or environment/command-line policy-path override. Restart Nova Imagery after edits.

## Install the policy

Copy [the example](../examples/config/classification.json) to the appropriate
fixed location:

| Platform | Policy file                                             |
| -------- | ------------------------------------------------------- |
| macOS    | `/Library/Application Support/Nova/classification.json` |
| Windows  | `C:\ProgramData\Nova\classification.json`               |
| Linux    | `/etc/nova/classification.json`                         |

An administrator must create and protect both the directory and file. On macOS
and Linux, use administrator/root ownership, directory mode `0755`, and file mode
`0644`. Ordinary users need read access and must not have write access to the
file **or its parent directory**. On Windows, grant Administrators and SYSTEM
write permissions and ordinary users read permissions through NTFS ACLs. The
Windows lookup currently uses the standard C-drive location shown above.

Application installation and executable files should also be administrator-owned.
Keeping a setting out of the UI does not replace operating-system permissions.
These are display markings, not authentication, clearance enforcement, data-loss
prevention, or a guarantee that source metadata is correct. Banners do not add
markings to exported image files or change their metadata.

A missing file disables banners. A present but unreadable or invalid file stops
startup with an error; Nova Imagery does not silently continue without the policy.

## Configuration

```json
{
    "application": {
        "label": "UNCLASSIFIED",
        "background": "#008000",
        "foreground": "#ffffff"
    },
    "products": {
        "enabled": true,
        "metadataKeys": ["Classification", "CollectionID.Classification"],
        "styles": {
            "UNCLASSIFIED": {
                "background": "#008000",
                "foreground": "#ffffff"
            }
        }
    }
}
```

`application` is a marking object or `null`. Its label appears below the native
window title bar and at the bottom of the application. Dialogs stay between
these banners. Markings wrap instead of truncating. Fullscreen video also keeps
application and product markings visible.

`products.enabled` independently enables product banners. Metadata is checked
against `metadataKeys` in order, case-insensitively. Exact flattened field names
are supported, as are dot-separated paths through nested metadata objects. The
first nonempty string is displayed above and below the product. Short levels
`U`, `C`, `S`, and `TS` expand to UNCLASSIFIED, CONFIDENTIAL, SECRET, and TOP SECRET,
including application labels. Suffixes such as `//...` are preserved. No
marking is invented when metadata is absent. JSON sidecar attachments are not
searched independently; a plugin must explicitly expose a marking in its product
metadata. SICD, SIDD, CPHD, and CRSD readers already expose a `Classification`
field when available.

Product colors first use an exact, case-insensitive match for the original label
in `styles`, then try the expanded label.
Unrecognized markings use neutral dark/white colors while retaining the full
label. Styles affect appearance only; Nova Imagery does not infer a classification
hierarchy or automatically adjust the application marking. Choose labels and
colors appropriate for your organization. Both colors use six-digit hex values.

Product windows, image editing, comparison, and fullscreen video display markings.
Multi-source graphs and comparison views retain distinct source markings rather
than choosing an assumed highest level. Product metadata and labels remain
plain text, never executable HTML. Policy files are limited to 128 KB; unknown
configuration fields and malformed styles are rejected.

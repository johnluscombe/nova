# Plugin-owned interfaces

Plugins can compile Vue templates into browser bundles and use them inside
per-run action dialogs. A plugin owns the controls, preview layout, and browser
framework. Nova Imagery owns the surrounding dialog, final validation, cancellation,
and the connection to the invoking action.

Simple plugins can omit `ui` and keep using Nova Imagery's declarative form. This feature
adds custom dialog bodies; it does not mount plugin code into Nova Imagery's component
root or add arbitrary application routes.

## Declare a compiled interface

The main-process plugin supplies an entry relative to its installed directory:

```ts
const values = await context.dialogs.configure(
    {
        title: "Process product",
        submitLabel: "Process",
        ui: { entry: "ui/options.html" },
        tab: settingsSchema
    },
    async (values, render) => calculatePreview(values, render)
);
if (values === null) return {};
```

`tab` remains the authoritative field schema. Nova Imagery validates preview inputs and
confirmed values against it even when the plugin supplies all visual controls.
Values are scalar invocation options, not saved preferences. The preview callback
runs in the owning plugin and can use its Python services and original source.

## Connect the browser bundle

Compile `.vue` components ahead of time and mount them after connecting:

```ts
import { createApp } from "vue";
import { connectPluginUI } from "@nova/plugin-sdk";
import RunOptions from "./RunOptions.vue";

connectPluginUI().then(api => {
    createApp(RunOptions, { api }).mount("#app");
});
```

The component receives a `PluginUIContext`:

| Service                   | Purpose                                                                    |
| ------------------------- | -------------------------------------------------------------------------- |
| `configuration`           | Dialog title, declared fields, and this run's initial defaults.            |
| `setValues(values)`       | Publish edits and invalidate previous preview approval.                    |
| `preview(values, render)` | Ask the invoking plugin to validate options and calculate a plan or image. |
| `submit()`                | Request confirmation of the current checked draft.                         |
| `cancel()`                | Dismiss the dialog and stop outstanding invocation work.                   |

Nova Imagery also provides its own Cancel and confirmation buttons. Confirmation remains
disabled until the current draft passes schema validation and a preview request
succeeds; a plugin cannot enable it by sending a UI-only success flag. Editing
values invalidates prior checks. Preview failures reject the browser promise,
so the component should present them as readable errors.

## Bundle requirements

The entry is a self-contained UTF-8 HTML fragment containing an application mount
point, inline compiled JavaScript, and inline styles. Bundle Vue and other runtime
dependencies with it. Inline fonts and images as data URLs. External JavaScript,
stylesheets, network calls, forms, and runtime template compilation are blocked
by the UI document's policy. No `eval` permission is provided.

SAR Processing's `scripts/build-ui.ts` demonstrates Vite library mode with an
IIFE bundle, extracted CSS, and an HTML-fragment packaging step. Its `ui/`
directory contains the actual Vue source. Rebuild and restart Nova Imagery to pick up a
changed installed plugin bundle; development plugin directories use the same
compiled assets.

## Host boundaries and lifecycle

Nova Imagery resolves entries through the invoking registered plugin. Absolute paths,
parent traversal, symlink escapes, and files over 4 MiB are rejected. Active
HTML is served from an unguessable `nova-plugin-ui:` URL and revoked when the
action completes, fails, or is cancelled. Installation paths are not browser URLs.

The frame has `sandbox="allow-scripts"` without `allow-same-origin`, Node
integration, or Nova Imagery's preload APIs. Its document has an independent CSP that
allows only inline scripts/styles and data images/fonts. Nova Imagery's main renderer
keeps its existing script policy. Messages are checked against the exact frame
window and a connection token; only draft, preview, submit, and cancel requests
are accepted. Host cancellation is passed to the plugin's existing operation
signal, which preview subprocesses should use.

This isolates browser interfaces; installed plugins' existing main-process
entry points remain trusted code. This is not a permission system for arbitrary
untrusted plugins.

See the [MDN iframe sandbox reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/iframe)
for the browser behavior underlying this boundary. See
[plugin testing](plugin-testing.md) for matching test hosts. Playwright should
use a host advertising `plugin-ui-v1` and locate plugin controls through `dialog.frameLocator("iframe")`; Nova Imagery's dialog
header and final confirmation buttons remain in the parent document.

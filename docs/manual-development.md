# Developing the user manual

Nova Imagery's searchable offline manual is a separate Vue/Vite application in `manual/`.
It builds automatically before development startup and Electron builds, then
ships with the application. Users open it from **Home → Help**.

```sh
npm run manual:dev
npm run manual:build
```

Edit Markdown files in `manual/chapters/`. The numeric filename prefix sets the
chapter order; the remaining filename provides its stable link. The first
heading supplies the title, and the first paragraph supplies the summary. New
chapter files are discovered automatically.

Chapters support headings, lists, tables, code blocks, blockquotes, and local
images. Relative links such as `[Scientific imagery](08-scientific-imagery.md)`
open the corresponding chapter. Markdown is compiled during the Vite build, so
the packaged manual needs neither a Markdown parser nor a web server at runtime.
Generated files in `src-electron/electron-assets/help/` are ignored by Git.

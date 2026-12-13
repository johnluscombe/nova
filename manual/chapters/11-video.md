# Video playback

Open local videos in movable player windows, alongside images in a workspace.

Use **Home → Image → Add Image**, drag videos into an open workspace, or import a
ZIP. The built-in Video plugin recognizes MP4, M4V, WebM, Ogg video, MOV, and MKV.
Playback depends on the codecs inside the file; H.264 MP4 and VP8/VP9 WebM are
useful starting points. Some MOV/MKV/Ogg codecs may not be supported. Nova Imagery reports
a playback error instead of attempting to convert an unsupported video.

Use the player's play/pause, timeline, volume/mute, and fullscreen controls.
The picture can be zoomed or rotated without changing those controls.
The player’s **Playback speed** button opens a slider that changes its rate from 0.25×
to 2×; **Loop** repeats it. Each video retains its own speed and loop settings
while switching between windows.
Videos start paused, and minimizing a video pauses playback. Closing its window
releases the file stream. Local files stream from disk, including seeking, so
large videos do not need to be loaded entirely into memory.

The **Video → View → Metadata** panel shows file size, file creation and
modification dates, container, MIME type, dimensions, and available duration.
The Video ribbon includes Eyedropper, Zoom, History, Transform, and Tools.
Eyedropper shows the current displayed frame’s HEX/RGBA color and supports pinning
and copying. Zoom provides wheel zoom, drag-to-pan, and ribbon Zoom In/Out/Fit.
Rotate/Flip and Adjust change the display without changing the source movie.
Adjust includes brightness, contrast, saturation, opacity, and color effects.
Undo/Redo restores these viewing edits, including Ctrl/Cmd+Z and
Ctrl/Cmd+Shift+Z (or Ctrl+Y). Display settings and zoom persist in workspaces.

**Home → Image → Export** copies the original video in its existing format.
Transcoding and changing containers are not supported. **Tools → Capture Frame**
pauses playback and opens an adjusted full-frame PNG with its source time in the
title. Zoom/pan are excluded. The captured image supports drawing, erasing, crop,
resize, and other standard editing tools.
Workspaces remember video references and window geometry. Videos reopen paused at
the beginning; playback position, speed, and loop preferences are not saved.

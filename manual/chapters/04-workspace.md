# Arranging image windows

Activate, move, resize, minimize, and restore workspace widgets.

## Work with several images

The application window and image widgets have separate window controls. Maximizing an image fills the workspace; maximizing Nova Imagery changes the desktop window.

- Click a window to activate it and bring it forward. Ribbon actions apply to that active window.
- Drag a window's titlebar to move it. Drag an edge or corner to resize it.
- Use its maximize control, or double-click its titlebar, to fill the workspace. Repeat to restore its previous size.
- Minimize a window to move it to the tray at the bottom. Click its tray button to restore it.
- Close a window to remove it from the workspace. This does not delete the source file.

## Keyboard positioning

Focus an image titlebar and use the arrow keys to move the window. Focus a resize handle and use the arrow keys to resize it. Hold Shift for larger adjustments. Windows are kept within the available workspace.

> **Keep in mind**
>
> Settings → General → Widget windows sets the default size for newly opened widgets. Existing and restored windows keep their saved sizes, fitted to the available workspace.

## Linked image windows

Click the link icon in each image window’s title bar to join the workspace’s
linked group. Linked windows share zoom, pan, and a hover crosshair. Use the
mouse wheel or **Image → Zoom → Zoom In/Zoom Out** to zoom, drag the image to pan, and choose **Fit**
to restore the full image. Keyboard controls include **+**, **−**, arrow keys,
and **Home** or **0** to fit. Polygon and crop modes keep their drawing controls.

Positions are matched relative to each image’s dimensions; this does not
geographically register different products. Unlinking keeps the window’s current
view and lets you navigate independently. Link membership and views are saved
with the workspace; hover crosshairs are temporary. Graphs and intermediate
diagnostic previews cannot join the group.

Zoom controls are available for ordinary and scientific images, even when no
windows are linked. Each image window shows its zoom relative to fit in a bottom-right status readout.

## Arrange and snap windows

The **Home → Window** group has **Arrange** and **Snap** menus for all image,
graph, and video windows.

- **Tile** fills the workspace with the visible windows in a grid.
- **Side by Side** places the active window on the left and its most recently
  used linked partner on the right. A minimized linked partner is restored. If
  the active window has no linked partner, another visible window is used. Other
  windows keep their positions.
- **Cascade** offsets the visible windows so their title bars remain accessible.
- **Minimize All** and **Restore All** hide and restore the workspace windows.
- **Restore Previous Layout** returns to the arrangement before the last command.
  This single previous layout is kept for the current session.

**Snap → Left Half/Right Half** fills that half of the workspace with the active
window. **Snap → Maximize** fills the workspace. You can also drag a title bar
until the window itself reaches a side or top edge. The cursor can stay inside
the workspace. Snapping starts only when the window reaches the actual edge;
there is no contact or release margin. A small deliberate-drag threshold avoids
triggering on tiny movements. A blue preview shows the target, and releasing
applies it. Moving back away from the edge clears the preview. At corners, the main drag
direction chooses between a half-window snap and maximizing. Dragging away from
a snapped or maximized position restores the free-window size. **Restore Window**
also returns it to its saved free rectangle.

Snapped and tiled regions follow workspace resizing, including sidebar changes,
and persist in workspaces together with free-window restore sizes. Arranging
windows keeps their image navigation, content, and link membership. For a linked
comparison pair, use Side by Side to fill both halves in one action.

## Compare images

Open two or more still images, then choose **Home → Window → Compare**. The
active image is selected on the left; a linked partner is preferred on the
right. Choose other open images from the selectors or use **Swap** to reverse
them. Videos, graphs, and intermediate diagnostic plots are excluded.

**Swipe** overlays both displayed previews. Drag the divider on the image or
use the slider below it to reveal either source. The divider also supports
arrow keys, Shift for larger steps, and Home/End. **Side by Side** shows both
previews in equal panes. Wheel to zoom and drag to pan; both views navigate
together. **Fit** restores the full images.

Comparison uses the current displayed scaling and colors. Navigation is matched
relative to image dimensions; this does not geographically register products or
compute numerical differences. Closing comparison leaves source windows and
workspace navigation unchanged. Comparison controls are temporary and are not
saved in workspaces.

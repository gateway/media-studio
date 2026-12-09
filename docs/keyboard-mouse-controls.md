# Keyboard And Mouse Controls

Media Studio shortcuts are ignored while you are typing in a field or when a blocking dialog is open.

## Studio

### Mobile navigation

On screens narrower than 768 px, **Menu** opens one bottom sheet. Workspace contains **Studio**, **Graph** and **Projects**; Library contains **Reference library** and **Media presets**. **Graph** is gray, disabled and labeled **Desktop only** in this sheet; desktop Graph navigation remains available. **Settings** is available directly below them, and the sheet shows the current credit balance. Each enabled destination closes the sheet and uses the existing Studio action and project context.

**All**, **Images**, **Videos** and **Favorites** stay visible above the gallery. **Create**, the current model and an expand arrow stay available in the compact composer below it. Expanding the composer keeps the current prompt and staged references.

When a project is selected, Menu also shows **Current project**, its name and **Exit project**. The name opens the current project workspace; Exit project returns to the global gallery using the existing project action.

Use **Close menu**, Escape or the shaded backdrop to dismiss the sheet. Keyboard focus stays inside while it is open and returns to Menu when dismissed. The sheet scrolls on short screens; the handle is a visual cue, with no swipe gesture.

### Keyboard

| Input | Action |
| --- | --- |
| `G` | Open Projects |
| `N` | Open Graph Studio |
| `P` | Open Presets |
| `S` | Open Settings |
| `I` | Open Reference Library |
| `C` | Collapse or expand the Studio composer |
| `ArrowLeft` / `ArrowRight` | Move through selected gallery assets |
| `Escape` | Close the asset inspector or lightbox |
| `ArrowUp` / `ArrowDown` | Move through prompt reference suggestions |
| `Enter` / `Tab` | Insert the selected prompt reference suggestion |
| `ArrowLeft` / `ArrowRight` on the desktop composer divider | Narrow or widen the composer; hold `Shift` for larger steps |
| `Home` / `End` on the desktop composer divider | Set the composer to its minimum or maximum width |

### Mouse

| Input | Action |
| --- | --- |
| Click a gallery item | Open the asset inspector |
| Click a favorite icon | Favorite or unfavorite the asset without opening it |
| Click the download beside the gallery media indicator | Save the original file, including the original GIF or SVG, without opening the inspector |
| Hover a GIF or video gallery item | Play its existing web preview; leaving the tile stops playback. Video previews are muted. Items without a web preview keep their thumbnail. Touch continues to open the inspector. |
| Click Projects, Presets, Reference library, or Settings | Open the matching Studio panel |
| Click Use preset | Apply it with an enabled compatible model. If none is available, keep the current draft and show an explanation in the preset browser. |
| Select **Image**, **GIF**, or **SVG** under the model picker | Choose an output group when the model supports several. Image includes the available still file formats. |
| Open a GIF or SVG in the gallery | Play GIFs and preview SVGs in the inspector. **Download SVG** saves the original from the tile or inspector. Gallery media indicators and downloads are at the bottom left; favorites are at the bottom right. |
| Click Add in References | Choose **Upload file** or **Choose from library** to append a reference if the model has room |
| Click Add in an empty preset image slot | Choose **Upload file** or **Choose from library** to fill that named slot |
| Click the dropdown in the bottom-right corner of a reference | Choose **Upload file** or **Choose from library** to replace that reference in place |
| Drag the desktop composer divider | Resize the composer without changing the draft |
| Click the arrow in the center of the desktop composer divider | Collapse the composer; click the left-edge arrow to reopen it at its saved width |
| Drag a gallery image onto a staged image reference | Replace that reference in place |
| Drop a gallery image or an image file onto the Add reference area | Append a reference if the model's reference count shows room, including while editing guidance |
| Click Expand image references | Manage references and the image to edit in a larger view |
| Click or drag onto a thumbnail drop area | Choose or upload a thumbnail image |

### Reference recovery

Every Reference library entry point, including Add and Replace, browses images, videos and audio across generated gallery assets and saved references. Model and slot rules still control which items can be attached; incompatible media can be previewed but cannot be selected. Use **All sources**, **Generated** or **Uploaded** independently of the media-type buttons and search. Older saved references without reliable source information remain available under **All sources**. Select thumbnails in the order you want to attach them, then choose **Add references**; selections remain while browsing filters and pages. **Cancel** leaves the composer unchanged. Slot and replacement pickers allow one item, and models retain their image, video and audio limits.

Click a preview to inspect it. The Reference library and Media Presets use matching modal dimensions with internal scrolling. **Scan uploads** imports existing upload files through the reference library. A successful scan notice clears automatically or can be dismissed; errors remain visible. If old reference origins are unavailable, **Uploaded** explains this and **View all sources** returns to the saved files. A trash button removes a saved reference from the library; generated gallery originals have no trash action in this picker.

Uploaded reference files can survive a reload in the same browser tab. This is temporary browser storage, not a permanent library import or backup. Stored files expire seven days after their last save, and clearing browser data or losing the tab's session can prevent recovery. Studio shows pending saves and storage failures; keep the original file if you need it later. Switching between standard references and Seedance inputs preserves their separate lists.

GIF details report the received file’s measured frame count and timing. A requested count or duration is guidance to the provider, not a fixed output guarantee. SVG preview is passive; download retains the original SVG.

### Image editor

Dragging, uploading or choosing an image from the library adds a reference. To edit image 1 with a supported model, choose **Edit image** on its pencil button or in the gallery inspector. Applying a selection or annotations marks image 1 in the reference grid. If the image has a saved draft, **Edit image** opens it. If image 1 is different, confirm to replace it. Its saved draft stays with the original image and the supporting images keep their numbers. Paint the area to change or draw annotations, describe the edit in the prompt, and choose **Apply** to save the draft. Reopen the pencil after a reload to keep editing. **Cancel** restores the previous target and leaves the last applied draft intact.

Image 1 is the target. Supporting images stay in displayed order. For example, draw boxes A and B on image 1, then ask Studio to place the product from image 2 in A and the artwork from image 3 in B. The model uses these as guidance, so exact placement may vary.

Applied guidance is saved with its original in the local data root, separately from the seven-day browser file cache. Applying guidance to a new upload can also save its original in the Reference Library. Back up the data root and original media to preserve these drafts. GIF and SVG gallery items cannot be opened as still-image edit targets. Model capabilities determine whether selection or annotation guidance is available and which output formats remain usable.

Use **Clear selection** or **Clear annotations** in the **Selected area** or **Annotated** menu on image 1 to delete the draft without removing the original. **Remove reference** detaches the image from the composer. Draft changes do not change the inputs of a job already queued. Available output formats depend on the model and the applied guidance. A model without guidance support leaves the saved draft untouched and uses the unmarked inputs.

## Graph Studio

Graph Studio shortcuts are ignored while you are typing in a node field.

### Keyboard

| Input | Action |
| --- | --- |
| `Space` | Open node search |
| `C` | Toggle the bottom console |
| `M` | Minimize the Media Assistant to its bottom pill, or restore it |
| `Cmd/Ctrl+Z` | Undo |
| `Cmd/Ctrl+Shift+Z` / `Ctrl+Y` | Redo |
| `Cmd/Ctrl+C` | Copy selected nodes |
| `Cmd/Ctrl+V` | Paste copied nodes |
| `Cmd/Ctrl+M` | Mute selected nodes |
| `Escape` | Close search, menus, previews, side panels, or rename mode |
| `ArrowLeft` / `ArrowRight` | Move through media preview overlay items |

### Mouse

| Input | Action |
| --- | --- |
| Click a node | Select it |
| Shift-click or Cmd/Ctrl-click a node | Add or remove it from the current selection |
| Drag a node | Move it |
| Drag from an output port to an input port | Create a wire |
| Drag from an occupied single-value input | Detach and reroute that wire |
| Right-click empty canvas | Open node search at the pointer |
| Right-click a selected node | Open the node context menu for the selection |
| Cmd/Ctrl-left-drag on empty canvas | Draw a selection box |
| Drag a group title | Move the group and its member nodes |
| Right-click a group title | Open group actions such as enable or mute |
| Mouse wheel / trackpad scroll | Pan or scroll the graph surface, depending on focus |

# 3D seat view

**English** | [Deutsch](SEAT-VIEW-3D.de.md)

With the 3D seat view, visitors can look at the hall from the seat they are about to buy
(**View from this seat**) or walk through the whole hall (**3D view of the hall**). It is an
impression, not a measurement. The scene is built from three kinds of files that you prepare once
per venue plan:

- a **hall model** (the empty room: walls, floor, ceiling, stage, balconies),
- a **chair model** that the viewer places at every seat,
- optional **3D objects** (speakers, mixing desk, pillars, a podium, stage stairs).

All models are binary glTF files (`.glb`). Chairs are never part of the hall model; the viewer
places them at the seats of the plan.

<table>
  <tr>
    <td width="50%" valign="top"><img src="../img/shop-3d-seat.webp" alt="View from a selected seat towards the stage with lit stage lamps" width="440"><br><sub>"View from this seat" for a selected seat</sub></td>
    <td width="50%" valign="top"><img src="../img/shop-3d-hall.webp" alt="Whole-hall view of the demo hall from above with seats, balcony and stage lighting" width="440"><br><sub>"3D view of the hall": the whole room from above</sub></td>
  </tr>
</table>

The pictures show the fictional demo hall that ships with the demo data (see
[Public demo](../operations/DEMO.md)); its generator
([`scripts/demo-3d`](../../scripts/demo-3d/README.md)) is a complete example of every model type
described here, including the stage lights.

## What the visitor sees

- In the seat list of the event page, each selected seat has a **View from this seat** button.
  A **3D view of the hall** button opens the whole-hall mode.
- Navigation: **drag** with the left mouse button to look around; **middle or right drag** (or
  two fingers on a touch screen) to move; **wheel** or **pinch** to zoom; **double-click** to go to
  a spot; arrow keys / WASD to walk, plus / minus to zoom, Home to reset.
- Browsers without WebGL see a note and can still choose seats on the plan.

<img src="../img/shop-3d-mobile.webp" alt="3D view from a seat on a phone" width="260" align="right">

- The view works on phones: one finger looks around, two fingers move and zoom. Phones and weak
  graphics chips use fewer real lights, so a scene with lamps stays smooth.

## 1. Prepare the models

### Requirements for GLB files

| Topic         | Requirement                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format        | Binary glTF 2.0 (`.glb`), a single self-contained file.                                                                                                        |
| Up axis       | **Y up.**                                                                                                                                                      |
| Unit          | **Metres.** Other units can be corrected with **Metres per model unit** (0.01 for centimetres, 0.001 for millimetres), but metres are simplest.                |
| Origin        | Hall: the origin is the reference you map the plan to (choose a corner or the centre of the stage). Chairs and objects: the **floor centre of the footprint**. |
| Front         | The front of a chair or object points to **+Z**.                                                                                                               |
| Textures      | Embedded, **1024 px or smaller** recommended (JPEG or PNG). Large textures cost memory on phones.                                                              |
| Compression   | **No Draco, no KTX2, no meshopt.** Files that require such extensions are rejected.                                                                            |
| External URIs | Not allowed. Everything must be inside the `.glb` (embedded `data:` URIs are fine).                                                                            |
| Size          | At most **64 MiB** per model; the JSON part of the file at most 8 MiB. Aim for far less (see performance tips).                                                |

### Workflow in Blender

1. Model the hall at real size, 1 Blender unit = 1 metre (Scene properties, Units: Metric, scale
   1.0). Keep chairs out of the hall model.
2. Model one chair separately. Put its origin on the floor in the centre of the seat, with the
   front of the chair facing **-Y** in Blender (the side you see in the Front view, numpad 1).
   The exporter turns this into glTF +Z.
3. Apply scale and rotation (Object, Apply, All Transforms) so that objects have scale 1.
4. Reduce the file: merge meshes with the same material, delete hidden geometry, bake lighting into
   textures if you like, and scale textures down to 1024 px.
5. Export with **File, Export, glTF 2.0 (.glb)**:
   - Format: **glTF Binary (.glb)**
   - Include: only what you need (no cameras). The viewer has its own lighting; lights are only
     needed for effects of your own (Data, Lighting, **Punctual Lights** on). They work in the hall
     model and in props of the 3D editor, not in chairs or in 3D objects of the 2D editor.
   - Optional: to hide an object (with its children and lights) in the whole-hall view but keep it
     in the seat view, for example light beams under a hidden ceiling, give it the boolean custom
     property `hideInOverview` = true and export with **Custom Properties** on (hall model and props
     of the 3D editor only).
   - Optional: stage light effects. Give a **material** the custom property `effect` with
     `beam` (a cone with smooth normals; fades at its edges), `glow` (a flat patch of light) or
     `halo` (a billboard around a lens: all four vertices on the lens centre, first UV map = corner
     offset in metres, second UV map = corner from -1 to 1). Colour is the material's emission,
     the opacity comes from the alpha of the first colour attribute, which the mesh must have.
     These effects are drawn additively and cost very little; they light nothing by themselves.
     The halo values are read as stored in the glTF file; Blender's exporter flips V, so enter
     `1 - v` there. Beam and glow geometry counts towards the size a 3D editor model is fitted to.
   - Real lights cost per pixel. Hall model and 3D editor props together use at most 32 point and
     spot lights, on phones, tablets and weak graphics chips only six (hall first, then the props),
     so export the important ones first.
   - Transform: **+Y Up** (the default). Check the result in the preview of the media library.
   - Mesh: **Apply Modifiers** on; **Compression (Draco): off**
   - Material: Export, Images: **JPEG** or **PNG**
6. Upload the file (next section) and check it in the preview. If a chair faces the wrong way,
   use **Extra rotation** at the chair settings instead of re-exporting.

## 2. Upload and manage models

Models live in the media library (**Media library**) as kind **3D hall model**, or are uploaded
directly in the 3D editor with **Upload GLB**. The library shows a rendered preview of each model
(with buttons to turn it by 90 degrees) and a **Download** button, so you can take a model out,
edit it and upload the new version. Uploads are validated; the error message names the problem
(damaged file, unsupported compression, too large).

## 3. Set up the 3D view of a plan

Open the venue plan (or the event's own copy on the event's **Seats & admission** tab) and choose
**3D view**. The page has these sections and a live preview (whole hall or from a chosen seat):

1. **Hall model:** choose the GLB, set **Metres per model unit** and, if needed, a position
   (X, Y, Z) and rotation of the model. **Base brightness** (0.05 to 1.5, default 1) scales the
   viewer's own lighting: lower it to darken the hall for mood, so that glowing (emissive)
   materials and lights of your models stand out.
2. **Plan to hall:** how plan pixels become metres in the hall. The default mapping is 0.01 metres
   per pixel (one plan pixel is one centimetre) with no offset. Each block can have its **own
   mapping**, for example a balcony on a different floor height (**Floor height**).
3. **Calibrate from reference seats:** pick two or more seats of one block and enter where they
   really are in the hall model (X and Z in metres; read them from your modelling tool). The
   mapping (scale, rotation, offset) is fitted by least squares and the remaining average error is
   shown; **Apply result** stores it. Tick the anisotropic option if X and Z scale differ (needs
   at least three seats). Calibrate each block that sits in a different place.
4. **Viewpoint:** eye height above the floor (default 1.2 m), an optional fixed look target.
   Without a target the view goes towards the stage of the plan, or straight ahead in the
   direction the seat faces.
5. **Field of view:** farther seats start with a narrower field of view so the stage does not
   look so far away. Base field of view (default 65 degrees) up to a reference distance
   (default 3.3 m); beyond that it narrows by a percentage of the base value per metre (default
   2.4 %), within a minimum and maximum. Visitors can still zoom; Home resets.
6. **Chairs:** the chair model, **Scale**, **Height offset**, **Extra rotation** (90, 180, 270 for
   models facing another direction) and an optional tint for free chairs. Without a chair model a
   simple built-in chair is used.
7. **Props:** boxes or models that are not part of the hall model. Most objects are easier to
   place in the 2D editor, see below.

**Save** stores the configuration; **Remove 3D view** deletes it (the uploaded files stay in the
media library).

<img src="../img/admin-view3d.webp" alt="The 3D editor in the admin with hall model, plan mapping and the live preview" width="900">

### Switch it on per event

The 3D view is **off for every event by default**. Switch it on in the event's **Sales settings** tab
(**Offer a 3D view from the seat**). It only appears when the event's plan has a hall model. If the
plan's 3D page says that the view is off for the event, it links to that setting.

## 4. Stairs and 3D objects in the 2D editor

Two element types in the seating plan editor appear in the 3D view:

- **Stairs** (stage stairs): drag a rectangle; its width is the stair width, its length the run,
  and the stairs climb towards the **top of the plan** (rotate the element to turn them).
  Properties: **Rise** (total height in metres), **Start height** (for stairs that begin on a
  stage deck or balcony), **Number of steps**, **Handrails (3D view)**, step colour and the colour of the treads.
- **3D object:** drag a rectangle for the footprint and choose a model in the properties. The
  model's origin is put at the floor centre of the footprint, its front (+Z) faces the top of the
  plan at rotation 0. Properties: **Height above floor** (hanging or on a podium), **Scale**,
  **Model turn**. **Fit footprint to model size** resizes the rectangle to the model.

The **rotation convention**: a positive rotation (`rotY`) turns the front (+Z) of a model towards
+X. This is the same for props in the 3D editor.

### Sounds on click

A 3D object can play sounds: add up to 12 under **Sounds on click** in its properties (upload
several files at once or choose from the media library). A visitor who clicks the object in the 3D
view hears one of them at random while the object jiggles. **Wobble strength** (0 to 2, default 1)
sets how much it moves; 0 keeps it still.

- Formats: MP3, OGG, WAV and M4A, at most 2 MB per file. Not every browser plays every format; MP3
  is the safest choice.
- Uploaded sounds are public like the 3D models. Only use recordings you may publish.
- A sound that a plan uses cannot be deleted in the media library.

### Hide an element in the shop plan

Tick **Hide in 2D shop plan** in the element's properties. The element stays in the editor and in
the 3D view but is not drawn in the shop's seating plan. This is useful for speakers, pillars and
other objects that would only clutter the 2D plan.

### Working with many elements

The editor panel **Elements and visibility** helps when objects overlap: show or lock 3D objects
(locked objects cannot be selected by accident), show only 3D objects, show elements hidden in the
shop, and search the element list. Click again on the same spot or Alt+click to select the element
underneath; right-click lists everything under the cursor; Tab / Shift+Tab select the next /
previous element. Labels can be moved with a handle on the canvas (the icon moves with the label);
**Reset label position** restores the default.

## 5. Stage lights

The viewer can show light in three ways, and you can combine them:

| What                | How to make it                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Light effects**   | Materials with the custom property `effect` (`beam`, `glow`, `halo`): soft cones of light in haze, light patches where a beam lands, glowing halos around lenses. |
| **Real lights**     | Spot and point lights of your glTF file. They light chairs, walls and floor (**Punctual Lights** on in the export). Limited to 32 per scene, six on phones.       |
| **Base brightness** | Setting of the plan's 3D page (0.05 to 1.5). Darkens the built-in lighting so that the effects stand out; real lights and effects are not dimmed.                 |

How to set it up:

1. Put the lamps into a **3D object** (a model prop on the 3D page, not a chair and not a 2D
   object). Give it a size equal to the model's bounding box so that it is not stretched, and
   position 0 / 0 / 0 if the model is built in hall coordinates.
2. For a beam model a hollow cone from the lens outwards with smooth normals. Give the mesh a
   colour attribute (`COLOR_0`) whose **alpha** is the opacity along the cone, usually fading
   towards the end. Colour and strength come from the material's **emission**.
3. End the beams where they hit something: floor, stage deck, wall or ceiling (a `glow` patch
   there looks good). Effects are not clipped by the room; the model has to stop them.
4. Optional: `hideInOverview` on lamps and beams that would disturb the whole-hall view, for
   example under a hidden ceiling.
5. Lower **Base brightness** (for example 0.7) until the beams read well.

Effects are drawn additively and cost very little. Real lights cost per pixel, so use a few and
export the important ones first. The demo hall's lamp rig is a ready-made example:
[`build_stage_lights` in `scripts/demo-3d`](../../scripts/demo-3d/build_demo_models.py) writes
the glTF file directly (cones with vertex alpha, halos, patches and spot lights).

## 6. Export, import and moving models

- **Export** of a master plan has the option **Include 3D models and sounds**. With it the download is a ZIP
  archive (`.tixplan.zip`, file version 4) with `plan.tixplan.json` and the models as ordinary
  `.glb` files in `models/` (sounds of 3D objects in `sounds/`). Without it you get a small `.tixplan.json` and have to choose the
  models again after importing.
- **Import** accepts the ZIP and plain JSON files of versions 1 to 4. **Older program versions
  cannot import new plan files**, update the target installation first.
- Limits and safety checks of imports are listed in
  [Seating plans, Export and import](SEATING-PLANS.md#export-and-import).
- To change a model: download it from the media library (or take it from the ZIP), edit it, upload
  it again and choose it in the 3D editor.

## Performance tips

- Keep the hall model to a few hundred thousand triangles; remove everything the visitor cannot
  see (the back of walls, the inside of furniture).
- Keep textures at 1024 px or smaller and reuse materials. Total file size under 20 MB loads
  comfortably on a phone connection.
- Use a **simple chair** model (a few hundred triangles): the viewer draws one copy per seat, for
  large halls several thousand.
- Prefer a few merged meshes over thousands of small objects.
- Use the preview of the 3D editor on a phone before you switch the view on for an event.
- Beams are cheap, real lights are not: keep them to a handful that matter (movers, key lights).

## Troubleshooting

| Problem                                     | Likely cause and fix                                                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Upload says the model could not be read     | Draco, KTX2 or meshopt compression, external files, or a damaged file. Export again without compression.                           |
| Upload says the model is too large          | Over 64 MiB. Reduce textures and geometry.                                                                                         |
| The hall is tiny or huge                    | Wrong unit. Set **Metres per model unit** (0.01 for centimetres).                                                                  |
| The hall is lying on its side               | The model is not Y-up. Export again with +Y up.                                                                                    |
| Chairs are outside or beside the hall       | Plan-to-hall mapping is off. Use **Calibrate from reference seats** for each block.                                                |
| Chairs face away from the stage             | Chair front is not +Z. Use **Extra rotation** (90, 180, 270).                                                                      |
| A balcony sits on the ground floor          | Give the block its own mapping with the right **Floor height**.                                                                    |
| The visitor sees nothing, no 3D button      | The view is off for the event (Sales settings tab) or the plan has no hall model.                                                  |
| "This browser cannot show 3D"               | No WebGL (old device, hardware acceleration off). Visitors can still choose seats on the plan.                                     |
| Importing a plan from a ZIP fails           | The archive is damaged, contains other files than `plan.tixplan.json`, `models/*.glb` and `sounds/*`, or exceeds the limits.       |
| Upload of a large plan fails behind a proxy | Raise the proxy's body limit, see [INSTALL.md](../operations/INSTALL.md) (nginx `client_max_body_size`; Cloudflare allows 100 MB). |

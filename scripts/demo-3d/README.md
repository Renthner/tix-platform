# Demo venue 3D models

3D models of the **fictional** demo venue "Hafenhalle Lindenhafen" for the 3D seat view of the
public demo. The generator is the only source: geometry and textures are created procedurally,
nothing is scanned, photographed, downloaded or taken from a real hall or product.

**Licence:** original work of this project, AGPL-3.0-only like the rest of the repository
(script, GLB files, textures and `layout.json`).

## Rebuild

Needs Blender 5.3 (its bundled Python and NumPy are enough). From the repository root:

```sh
blender --background --factory-startup --python scripts/demo-3d/build_demo_models.py
```

(Windows: `"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" ...`.)

Output: `packages/core/assets/demo-models/`. The run prints size, triangle count, bounding box
and SHA-256 per file, and fails on external URIs, required glTF extensions or a broken size
budget (hall 1.5 MiB, all models 3 MiB). With the same Blender version the output is
deterministic. Do not edit the generated files by hand.

| File                | Content                                                                             |
| ------------------- | ----------------------------------------------------------------------------------- |
| `hall.glb`          | Hall shell: walls, stage curtain, balcony with stairs, doors, ceiling               |
| `chair.glb`         | Theatre chair (0.49 m wide, seat height 0.45 m)                                     |
| `stage.glb`         | Stage deck, 13.6 x 3.5 m, 1.0 m high                                                |
| `pa_speaker.glb`    | Loudspeaker stack                                                                   |
| `mixing_desk.glb`   | Front-of-house desk                                                                 |
| `drumkit.glb`       | Drum kit                                                                            |
| `keyboard.glb`      | Stage piano on a stand                                                              |
| `mic_stand.glb`     | Microphone stand                                                                    |
| `guitar_stand.glb`  | Guitar on a stand                                                                   |
| `stage_monitor.glb` | Floor monitor wedge                                                                 |
| `stage_lights.glb`  | Truss with eight lamps and two beams over the audience (light effects, spot lights) |
| `layout.json`       | 3D configuration of the demo seating plan                                           |

`stage_lights.glb` is written directly by the script (a small glTF writer, no Blender export): the
glTF light effects (`effect` material extras with vertex alpha) and spot lights are not something
Blender's exporter produces. It is a 3D editor prop of the demo plan; `layout.json` gives it the
size of its bounding box and the plan a **base brightness** of 0.7 so that the beams show.

All models: binary glTF 2.0, metres, Y up, embedded PNG / JPEG textures of at most 512 px,
origin at the floor centre of the footprint, front = +Z. The hall is placed at the world origin.

## `layout.json`

The configuration matches the plan built by `buildHafenhalle` in
`packages/core/src/demo/lindenhafen.ts`. If that plan changes (rows, stage, entrances), change the
generator too: it repeats the plan numbers it depends on.

| Key       | Meaning                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------- |
| `hall`    | File of the hall shell (`modelAssetId` of the seat map's `view_3d`).                           |
| `chair`   | File of the chair (`seatStyle.chairModelAssetId`).                                             |
| `view3d`  | `view_3d` without the asset ids. World values in metres, angles in degrees.                    |
| `objects` | `PROP_3D` plan elements: `file`, `label` per locale, rect footprint and `style.prop3d` values. |
| `stairs`  | `STAIRS` plan elements (stage steps): rect and `style.stairs` values; colours are `#rrggbb`.   |

The seed has to:

1. upload every referenced file as a `VENUE_MODEL` media asset and put the asset ids into
   `view3d.modelAssetId`, `view3d.seatStyle.chairModelAssetId` and `style.prop3d.modelAssetId`
   (one asset per file; several objects share it);
2. replace `section: "balcony"` in `view3d.planToWorld.sections[]` with `sectionId` = the id of
   the balcony section.

Units: `x`, `y`, `width`, `height` of `objects` and `stairs` are **plan pixels** (top-left corner
of the rect, canvas 1800 x 1260). `baseMetres`, `riseMetres`, `floorY`, `offsetX`, `offsetZ`,
`eyeHeight`, `lookAt` and `referenceDistance` are metres. `scaleX` / `scaleY` are metres per plan
pixel. `yawOffsetDeg` is added to the element's facing.

Mapping: `X = x * 0.02 - 18`, `Z = y * 0.025 - 16`; stalls floor 0 m, balcony floor 2.7 m.
A section entry replaces the default completely, therefore the balcony entry repeats the mapping.
Objects keep `rotation: 0` and turn with `yawOffsetDeg` only (a rotated rect would pivot around its
top-left corner). Objects and stairs always use the default mapping.

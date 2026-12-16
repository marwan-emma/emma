# Scene contract

`src/scene/index.js` is the swap point. A scene is an object with these fields;
`buildScene(scene)` returns it ready to render. Anything a new scene does not
provide should be given a harmless default in its adapter.

| field | type | meaning |
| --- | --- | --- |
| `id` | string | scene name, shown nowhere, used in logs |
| `root` | THREE.Object3D | everything the scene adds to the three.js scene |
| `player` | THREE.Object3D or null | the character Play drives; null if the scene has none |
| `groundHeight(x, z)` | number | walkable floor height at a point; 0 if flat |
| `bounds` | {x0,x1,z0,z1} | walk area for the player, clamped in menu.js |
| `playSpawn` | {pos:[x,y,z], yaw, camPos:[x,y,z], camLook:[x,y,z]} | where Play starts the player and the chase camera |
| `menuCam` | {from, to, lookFrom, lookTo} | the menu camera drifts between `from` and `to` (ping-pong), looking between `lookFrom` and `lookTo` |
| `exposure` | {menu, play} | tone-mapping exposure multipliers; brightness setting scales them |
| `showPlayer(bool)` | fn | hide the player + held prop on the menu, show them in play |
| `update(dt)` | fn | per-frame animation (mixers) |
| `setLocomotion(speed, runBlend)` | fn | animation weights from movement speed; no-op if the scene has no character |
| `placeProp(pos, yaw, tmpVec)` | fn | per-frame placement of a held prop; no-op if none |
| `flicker(t)` | fn | optional light animation |
| `dispose()` | fn | optional teardown |

`manifest.json` lists the asset keys the build inlines:
`{"scene": "...", "assets": ["emma", "door", ...]}`. Each key must have a
matching `opt/<key>.opt.glb` (or the manifest path scheme is extended in
build.mjs). The scene module loads them with the `load(key)` helper.

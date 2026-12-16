# EMMA

A first-person horror game that runs in the browser and on Android. Chapter one is a
house at night: you are a girl with a torch, and the house is dark on purpose.

This repository is the source and the runtime assets. It is here so the game can be read,
built and looked inside.

## What is in here

    src/menu.js            the app: menu, settings, play loop, camera, input
    src/scene/house.js     the house scene: rooms, furniture, lights, the player rig
    src/scene/house3.js    the rebuilt period bedroom (behind ?house3=1)
    src/scene/             other scenes and helpers (hospital, road, arms, viewmodel)
    src/page.css           the page and the UI
    build-house.mjs        the build: bundles src/menu.js into a single page
    house/assets/          .glb models, textures and audio the game loads
    house/spec.json        the scene spec the build reads
    music/                 the menu theme

## Build and run

    npm install
    node build-house.mjs

That writes `build/site/`: an `index.html` with the whole game bundled into it, plus the
copied assets. Serve that folder with any static file server and open it. There is no
server-side component.

    npx serve build/site        # or: python3 -m http.server -d build/site 8080

Node 18 or newer. The two dependencies are pinned: three 0.187.0 and esbuild 0.28.2.

## Controls

Desktop: WASD or the arrow keys to move, the mouse to look, F for the torch, Enter to
confirm in menus.
Phone: a virtual stick on the left, drag to look, on-screen buttons for the torch.

The game is built phone-first and is played in landscape.

## What is not in this repository

- `node_modules/` and `build/` - dependencies and build output, both generated.
- `*.fbx` source rigs and `.blend` files - large, and licensed separately from the game.
- the Android build (`.apk`) and packaged zips.

## Assets and credits

The scene models are CC0 / CC-BY free assets. The period bedroom used behind `?house3=1`
is "The Bathroom (Free)" by Evan on Sketchfab, CC BY, and is credited in the game's
credits screen. Each asset keeps its own licence; check before redistributing a model on
its own.

## State of the build

The game is in active development. The default scene is the original house. The rebuilt
bedroom is reachable behind the `?house3=1` URL parameter and is not finished.

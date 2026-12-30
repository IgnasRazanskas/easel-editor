<div align="center">

<img src="resources/icon.png" alt="" width="96" />

# Easel

**A free and open source desktop editor for [PlayCanvas](https://playcanvas.com) games.**

Build scenes, write scripts, press Play, and ship to the web or Windows.

[![License: MIT](https://img.shields.io/badge/license-MIT-3b82f6)](LICENSE)
[![Windows, macOS and Linux](https://img.shields.io/badge/runs%20on-Windows%20%7C%20macOS%20%7C%20Linux-3b82f6)](#getting-started)

[Download](https://github.com/IgnasRazanskas/easel-editor/releases) ·
[Documentation](docs/README.md) ·
[Packages](https://easel.ignasr.com/packages/) ·
[Contributing](CONTRIBUTING.md)

<img src=".github/images/editor.png" alt="The Easel editor with a small island village open in the Scene view" width="900" />

</div>

Easel runs on your computer and needs no account. A project is an ordinary folder with a
[Vite](https://vite.dev) and PlayCanvas app in it, and scenes are saved as readable JSON, so everything
you make is yours to edit, version and host as you like.

## Features

- **Scene editing**: gizmos with snapping, multi-selection, undo for every edit, and panels you can
  arrange any way you like.
- **Prefabs**: reusable objects with overrides and variants.
- **Scripts as components**: write PlayCanvas scripts in JavaScript or TypeScript, and set their
  attributes in the Inspector.
- **Models, materials and animation**: drop in a `.glb` file and use its meshes, materials and clips.
  Connect clips in a visual animation graph, with blend trees and layers, and place events such as
  footsteps on their frames.
- **Everything else in a game**: lights, particles, sound, physics, UI and post-processing.
- **Instant Play**: run the game in one or more windows, or on your phone with a QR code. Changes to
  the scene show up while it runs.
- **Builds**: export a website or a Windows app that players start without installing anything.
- **Packages**: share code and assets between projects, or add
  [multiplayer](https://github.com/IgnasRazanskas/easel-multiplayer) and new editor tools.
- **Git built in**: commit, switch branches, and compare or merge scenes object by object.
- **AI, if you want it**: let Claude or ChatGPT work on your project in a panel of the editor, using
  your own Claude Code or Codex.

<div align="center">
<img src=".github/images/play.png" alt="The same village running as a game" width="900" />
</div>

## Getting started

1. Download the installer for Windows, macOS (Apple chips) or Linux from the
   [releases page](https://github.com/IgnasRazanskas/easel-editor/releases). To use Easel on Windows
   without installing it, take the `windows-portable.zip`, extract all of it and start `Easel.exe`.
2. Start Easel and choose **New Project**. Start with a small scene and a sample script, a first person
   level, or an empty scene.
3. Press **Play**.

Already have a Vite and PlayCanvas project? Choose **Open Project…** instead.

> [!NOTE]
> The installers are not signed yet, so your system may warn you the first time. On Windows, choose
> **More info ▸ Run anyway**. On a Mac, choose **Open Anyway** in System Settings ▸ Privacy & Security.

### Run from source

You need [Node.js](https://nodejs.org) 22.13 or newer.

```sh
git clone https://github.com/IgnasRazanskas/easel-editor.git
cd easel-editor
npm install
npm run dev
```

## Documentation

| Guide                                      | What is in it                                 |
| ------------------------------------------ | --------------------------------------------- |
| [The editor](docs/editor.md)               | Panels, tools, shortcuts, Play and Build Game |
| [Projects](docs/projects.md)               | Files of a project and how the game runs      |
| [Scripts](docs/scripts.md)                 | Writing scripts and their attributes          |
| [Assets](docs/assets.md)                   | Models, materials, textures and animation     |
| [Packages](docs/packages.md)               | Using, making and sharing packages            |
| [Extending Easel](docs/editor-packages.md) | Adding your own panels, tools and commands    |

[All documentation](docs/README.md), including the file formats and what Easel cannot do yet.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set
up the project and how the code is organised.

## License

Easel is [MIT licensed](LICENSE). Games you make with it are yours, and do not have to credit Easel.

Easel is an independent project and is not affiliated with PlayCanvas.

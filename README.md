# Spine Universal Viewer & Exporter

A lightweight, browser-based tool for viewing, rendering, and exporting Spine skeletal animations. Originally developed for Guardian Tales assets, the project provides a universal workflow for compatible Spine 3.8 models.

Designed with image quality, performance, simplicity, and ease of use in mind.

## Features

- **Universal Asset Loading** — Select skeleton, atlas, and texture files directly through the interface.
- **Real-Time Preview** — View Spine models and switch between available animations.
- **High-Resolution Rendering** — Export images at resolutions up to 8192 × 8192 pixels.
- **Advanced PNG Export** — Supports 8-bit indexed, 32-bit RGBA, and 64-bit RGBA PNG formats.
- **Transparent Background** — Export images with alpha channel support.
- **Supersampling** — Optional 2× supersampling for smoother edges.
- **PMA Support** — Premultiplied alpha rendering for compatible textures.
- **Video Export** — Export complete animations in WebM format at a fixed 30 FPS.
- **Optimized Performance** — Controlled frame processing and encoding queues to reduce browser load.
- **Local Processing** — All assets are processed locally without uploading files to external servers.
- **Standalone Interface** — A single HTML file with structured and readable source code.

## Technical Specifications

| Parameter | Specification |
|---|---|
| Spine Runtime | 3.8 |
| Rendering Engine | WebGL |
| Image Format | PNG |
| Image Resolution | 2048 / 4096 / 8192 |
| PNG Color Depth | 8 / 32 / 64-bit |
| Supersampling | 1× / 2× |
| Texture Alpha | Premultiplied Alpha (PMA) |
| Video Format | WebM |
| Video Resolution | 2048 × 2048 |
| Video Frame Rate | 30 FPS |
| Video Bitrate | 20 Mbps |

## Supported File Formats

| Asset Type | Extensions |
|---|---|
| Skeleton | `.skel`, `.skel.bytes`, `.json` |
| Atlas | `.atlas`, `.atlas.txt` |
| Texture | `.png`, `.webp` |

## Project Structure

```text
Spine-Universal-Exporter/
├── spine_universal_exporter.html
├── Spine/
│   ├── spine-player.js
│   └── spine-player.css
├── TextAsset/
│   ├── *.skel.bytes
│   └── *.atlas.txt
└── Texture2D/
    └── *.png
```

## Getting Started

### Requirements

- A modern Chromium-based browser, such as Google Chrome or Microsoft Edge.
- WebGL support.
- WebCodecs support for video export.
- Compatible Spine 3.8 runtime files.
- Python 3 or another local HTTP server.

### Installation

1. Download or clone the repository.
2. Place the Spine runtime files in the `Spine` directory.
3. Place your skeleton and atlas files in the `TextAsset` directory.
4. Place your textures in the `Texture2D` directory.
5. Start a local HTTP server from the project directory.

## Usage

1. Select the skeleton file.
2. Select the corresponding texture atlas.
3. Select one or more matching textures.
4. Load the model.
5. Choose an animation from the available list.
6. Configure the image export settings.
7. Export the current frame as a PNG or the complete animation as a WebM video.

## Rendering and Performance

The export renderer operates independently of the preview window, allowing high-resolution output regardless of the browser viewport size.

Video export uses controlled frame-by-frame rendering and encoding to reduce resource consumption and maintain browser responsiveness.

High-resolution image exports may require significant GPU memory. Export performance depends on the complexity of the model, selected resolution, browser capabilities, and available hardware.

## Compatibility and Limitations

- Designed for models compatible with the Spine 3.8 runtime.
- Textures must be compatible with premultiplied alpha rendering.
- Newer Spine versions may require a different runtime.
- The 64-bit PNG option provides a 16-bit-per-channel file format but does not increase the native color precision of the current renderer.
- Video encoding requires browser support for the WebCodecs API.

## Privacy

All rendering, asset processing, and file generation are performed locally within the browser. No external processing service is required.

## Disclaimer

This is an independent, unofficial project and is not affiliated with Esoteric Software, Kong Studios, or Kakao Games.

Spine runtimes and third-party game assets remain subject to their respective licenses and copyright restrictions. Users are responsible for ensuring that they have the necessary rights to use and export their assets.

## Acknowledgements

- **Esoteric Software** — Spine animation technology and runtime.
- **Guardian Tales** — Original inspiration for the project.

---

*Built for high-quality rendering, efficient animation export, and a streamlined asset workflow.*

# Spine Universal Viewer & Exporter

![Version](https://img.shields.io/badge/version-20.7-blue)
![Spine](https://img.shields.io/badge/Spine-3.8-orange)
![WebGL](https://img.shields.io/badge/rendering-WebGL-green)
![Platform](https://img.shields.io/badge/platform-Web%20%7C%20Mobile-blue)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

A browser-based tool for viewing, configuring, rendering, and exporting Spine skeletal animations. Originally developed for Guardian Tales, it supports compatible Spine 3.8 illustrations and pixel-art characters through a unified, responsive interface.

## Features

### Asset library

- Import multiple skeletons, atlases, textures, and background images at once.
- Automatically associate resources using file names, atlas pages, and compatibility checks.
- Share atlases and textures between directional skeletons.
- Switch between loaded assets without importing them again.
- Display loading stages, progress, and resource validation errors.
- Automatically distinguish recognized pixel assets from illustrations.

### Preview and animation

- Real-time Spine animation preview with playback controls.
- Optional asset backgrounds, automatically detected by matching names.
- Proportional WebGL background rendering with cached textures for efficient preview.
- Responsive desktop and mobile layout.
- Integrated, expandable configuration guides (Russian interface).

### Rendering controls

- Original, preset, and custom output dimensions.
- Optional 2× supersampling and configurable texture filtering.
- PMA, Straight to PMA, and Straight Alpha texture modes.
- PMA is recommended for compatible Guardian Tales assets.
- Format-specific controls are disabled when unsupported.
- Backgrounds can be enabled for preview and export when a matching image is available.

### Pixel-art tools

- Front, Back, and Side skeleton switching with horizontal mirroring.
- Animation search and category filtering.
- Multiple animation tracks and independent facial expression selection, where supported by the skeleton.
- Pixel Art Mode with integer scaling (1×, 2×, 3×, 4×, 8×, 16×).
- PNG sprite sheet export with configurable frame rate and column count.
- Nearest filtering and no supersampling by default, with manual rendering adjustments available.

## Export specifications

| Setting | Image export | Animation export |
|---|---|---|
| Formats | PNG, WebP, JPEG | WebM (VP8/VP9), MP4 (H.264), GIF |
| Resolution presets | Original, 2048, 4096, 8192 | Original, 2048, 4096 |
| Custom dimensions | Up to 8192 px per side | Up to 4096 px per side |
| Frame rate | Current frame | 24, 30, 60 FPS |
| Animation range | Current pose | Full animation or selected time range |
| Bitrate | Not applicable | Auto, 5/10/20/50/100 Mbps, custom (except GIF) |
| Bitrate mode | Not applicable | VBR / CBR for WebM |
| Supersampling | 1× / 2× | 1× / 2× |

Limits depend on GPU, browser, encoder, and available memory. WebM and MP4 require even custom dimensions in this application.

| Format | Details |
|---|---|
| PNG | Lossless; 8-bit indexed, 32-bit RGBA, or 64-bit RGBA; transparency supported |
| WebP | Adjustable quality and transparency |
| JPEG | Adjustable quality; no transparency |
| WebM | WebCodecs-based VP8/VP9 encoding; reliable alpha export is not guaranteed |
| MP4 | Browser-dependent MediaRecorder encoding; no transparency |
| GIF | Looping animation; fixed palette of up to 256 colors and binary transparency |
| Sprite Sheet | PNG grid of animation frames with consistent framing; pixel assets only |

64-bit PNG stores 16 bits per channel but does not increase the native precision of the renderer. Raw PMA PNG output is intended for diagnostics. Enabling an asset background disables incompatible transparency and Raw PMA controls.

## Feature availability

| Feature | Illustrations | Pixel assets |
|---|---|---|
| Standard Spine preview | Yes | Yes |
| Image and animation export | Yes | Yes |
| Asset background | If available | If available |
| Direction switching and animation browser | No | Yes |
| Animation tracks and facial expressions | No | Yes |
| Pixel Art Mode and Sprite Sheet | No | Yes |
| Skin & Attachment Manager | In development | In development |
| Animation Events | In development | In development |
| Animation Queue | In development | In development |

Features marked as in development are intentionally disabled. Unrecognized asset types may also have advanced controls disabled.

## Supported input files

| Resource | Extensions |
|---|---|
| Skeleton | `.skel`, `.skel.bytes`, `.json` |
| Atlas | `.atlas`, `.atlas.txt` |
| Texture and background | `.png`, `.webp` and other browser-decodable images where compatible |

Example illustration set:

```text
illust_alicia_yuusha.skel.bytes
illust_alicia_yuusha.atlas.txt
illust_alicia_yuusha.rgba4444.webp
bg_alicia_yuusha.webp
```

Example pixel-character set:

```text
knight_female_worker_front.skel.bytes
knight_female_worker_back.skel.bytes
knight_female_worker_side.skel.bytes
knight_female_worker.atlas.txt
knight_female_worker.webp
```

Keep atlas page names and resource names consistent. Background matching uses the `bg_` prefix and the corresponding asset name. Ambiguous or missing resources may prevent a set from loading.

## Project structure

```text
Designer Illustrations Guardian Tales/
├── index.html           # Interface and help sections
├── style.css            # Layout and responsive styles
├── script.js            # Asset management, rendering and export logic
├── README.md
├── LICENSE
├── Spine/
│   ├── spine-player.js
│   └── spine-player.css
├── TextAsset/           # Optional local skeleton and atlas storage
└── Texture2D/           # Optional local texture and background storage
```

## Getting started

### Requirements

- Compatible Spine 3.8 runtime (developed against 3.8.87).
- Modern browser with WebGL support. Chrome or Edge is recommended.
- WebCodecs for WebM export; compatible MediaRecorder support for MP4.
- A local HTTP server or static web hosting. Use localhost or HTTPS for secure-context APIs.

### Installation

1. Clone or download the repository.
2. Place the legally obtained compatible Spine runtime files in `Spine/`.
3. Start a local server from the project root:

   ```bash
   python -m http.server 8000
   ```

4. Open [http://localhost:8000/](http://localhost:8000/).

No application build step or package installation is required. The asset folders are optional; files are selected through the browser interface.

### Usage

1. Select one or more skeletons, atlases, and textures (including optional backgrounds).
2. Add the resources and wait for the loading process to finish.
3. Select an asset from the library and choose an animation.
4. Configure rendering, background, and export settings.
5. For animation export, choose the desired time range, format, resolution, and FPS.
6. Download the image, animation, or sprite sheet.

## Recommended rendering settings

| Setting | Illustrations | Pixel assets |
|---|---|---|
| Supersampling | 2× | 1× (disabled) |
| Filtering | Auto (Linear) | Nearest |
| Texture alpha | PMA for compatible GT textures | PMA for compatible GT textures |
| Image format | PNG RGBA 32-bit | PNG RGBA 32-bit |
| Scaling | Original or custom | Integer scaling when using Pixel Art Mode |

Use the alpha mode appropriate to the source texture. Incorrect alpha interpretation can introduce halos or other blending artifacts.

## Performance and limitations

- Export rendering is independent of the preview window size.
- High resolutions, long animations, and supersampling can consume substantial GPU and system memory, especially on mobile devices.
- GIF has limited color precision and no partial transparency.
- Codec availability varies by browser and device; unsupported options may be disabled or rejected during export.
- The current WebM encoding path does not guarantee transparent output.
- The asset library is session-based and is not retained after closing or reloading the page.
- Animation layers depend on the structure of the loaded skeleton and may conflict.
- Preview framing can differ from export framing when the selected dimensions or animation bounds differ.
- Newer Spine data versions may require a different runtime.
- Mobile compatibility and export behavior may vary; comprehensive cross-browser testing is not complete.

## Privacy

Asset processing, rendering, and file generation take place locally in the browser. No external processing service is required. The application can run offline when its files and runtime are available locally.

## License and disclaimer

The project's own code is provided under the [MIT License](LICENSE). This does not grant rights to the Spine runtime or third-party game assets. Spine runtimes are subject to their own [license terms](https://esotericsoftware.com/spine-runtimes-license). Guardian Tales assets remain the property of their respective rights holders.

This is an independent, unofficial project and is not affiliated with Esoteric Software, Kong Studios, or Kakao Games. Users must ensure they have the necessary rights to use, export, and distribute their resources.

## Acknowledgements

- [Esoteric Software](https://esotericsoftware.com/) - Spine animation technology.
- Guardian Tales - the original inspiration for the project.

---

*Built for high-quality rendering, flexible animation export, and a streamlined asset workflow.*

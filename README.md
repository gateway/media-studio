# Media Studio

**Noncommercial source-available software.** Copyright (c) 2026 Gateway. Use is governed by [LICENSE](LICENSE) and [ADDITIONAL_TERMS.md](ADDITIONAL_TERMS.md). Commercial use requires prior written permission. Contact [Gateway on X](https://x.com/gateway).

The additional terms restrict AI training and substantial code extraction or reproduction without prior written permission. AI-assisted work on your licensed copy and contributions are permitted within those terms.

**Create images, direct video, and build soundtracks in one local workspace.**

Media Studio brings AI generation, a searchable media library, reusable presets, and visual workflows together. Make a product shot, develop a character, plan a storyboard, animate a scene, or turn a creative process into something you can run again.

Choose from GPT Image, Nano Banana, Seedance, Kling, and Suno through [Kie AI](https://kie.ai?ref=e7565cf24a7fad4586341a87eaf21e42). Your projects, saved prompts, presets, references, and generated files live on your machine, with generation requests sent to the selected providers.

**New in [1.2.0](docs/releases/v1.2.0.md) — December 18, 2026:** Generate and edit with Nano Banana 3, split images into layers, cut out objects, and upscale stills. Arrange layers in the image editor, save a copy, or use the composition as a new reference.

![Media Studio gallery and prompt workspace](docs/images/media-studio.jpg)

[Install](#install-and-start) · [Features](#make-more-with-your-media) · [Models](#supported-models) · [Graph Studio](#graph-studio-experimental) · [Media Assistant](#media-assistant-experimental)

## Install and start

You need **Git and Node.js with npm**. Check what is already installed before adding anything. Node 22.23.5 is the verified release version; existing Node 24 installations do not need an automatic downgrade, but their Windows compatibility is still being verified. Setup installs the Python tools Media Studio needs. To generate media, you'll also need a [Kie AI account](https://kie.ai?ref=e7565cf24a7fad4586341a87eaf21e42), an API key, and credits. You can complete setup without a key and add it later.

The setup helper prepares Media Studio and its starter presets. It asks for your KIE API key and checks whether Codex is available for optional AI prompt tools.

### macOS

Install from Terminal:

```bash
git clone https://github.com/gateway/media-studio.git
cd media-studio
./scripts/onboard_mac.sh
```

Start whenever you're ready:

```bash
./scripts/run_studio_mac.sh
```

Setup offers a **Media Studio.app** Desktop icon. Double-click it to start Studio and open your browser. Existing users can add it with `npm run desktop:install:mac`. You can also double-click **Start Media Studio.command** in the Media Studio folder. To stop Studio, close the Terminal window that started it, press Ctrl+C in that window, or use **Stop Media Studio.command**. See the [macOS desktop instructions](docs/getting-started-mac.md#5-start-the-app).

<details>
<summary><strong>Windows — native PowerShell setup</strong></summary>

Install:

```powershell
git clone https://github.com/gateway/media-studio.git
cd media-studio
powershell -ExecutionPolicy Bypass -File .\scripts\onboard_windows.ps1
```

Start:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\run_studio.ps1
```

Stop:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop_studio.ps1
```

[Full Windows guide](docs/getting-started-windows.md)

</details>

<details>
<summary><strong>Linux — desktop or workstation setup</strong></summary>

Install:

```bash
git clone https://github.com/gateway/media-studio.git
cd media-studio
./scripts/onboard_linux.sh
```

Start:

```bash
./scripts/run_studio_linux.sh
```

Stop:

```bash
./scripts/stop_studio_linux.sh
```

[Full Linux guide](docs/getting-started-linux.md)

</details>

The launcher starts Studio and opens it in your browser. If another app is using its usual address, it chooses an available one and shows the link. Media Studio handles video previews automatically; a separate FFmpeg installation is optional.

Need help? Start with the [macOS guide](docs/getting-started-mac.md), [prerequisites](docs/prerequisites.md), or [more setup options](docs/advanced-runtime.md).

## Make more with your media

- **Generate and revise.** Create images from text, edit images with references, animate stills, direct video with first and last frames, or guide motion with a video clip. Each model shows the inputs and options it supports.
- **Guide image edits.** Choose **Edit image** on a supported still image, paint a selection or draw annotations, then **Apply**. The original remains intact, with supporting references kept in order. Guidance does not guarantee exact targeting. See [editor controls and draft retention](docs/keyboard-mouse-controls.md#image-editor).
- **Pick up where you left off.** Create Revision restores an earlier result's prompt, model, settings, and references. Retry failed jobs or use previous results as the starting point for something new.
- **Keep a creative library.** Browse your local gallery, organize work into Projects, and reuse images from the Reference Library without losing the global view of your work.
- **Make a look repeatable.** Media Presets combine prompt templates, editable fields, image slots, model defaults, and thumbnails. Import and export bundles to share them between installs.
- **Give prompts a reusable structure.** Prompt Recipes save instructions and inputs for repeatable drafting and visual workflows. Choose Codex, OpenRouter, or a compatible AI service running on your computer for supported prompt tasks.
- **Know what is happening.** Follow queued, running, completed, and failed jobs. Expand a batch to see large previews, prompts, estimates, and any errors. Open a result in the full viewer. Review estimated credits and USD costs before generation; recorded OpenRouter spending appears separately.
- **Own your working library.** Your projects, uploads, presets, and results stay in your local data folder. AI requests go to the provider you choose.

Starter presets include **Photo Restoration**, **3D Caricature Style**, **2x2 Pose Grid**, **Exploding Food**, **Food Recipe Infographic**, **Giant Animal Anywhere**, and **Selfie with Movie Character**. Build your own from the Presets page and choose compatible image models.

## Supported models

Choose image and video models in Studio, music in Graph Studio, and optional AI tools for writing prompts or understanding images. Open **Models** in the app to see the available choices and their options.

### Image models

| Model | What you can do |
| --- | --- |
| **GPT Image 2** | Create and edit images with references in your chosen order |
| **GPT Image 2.5 Flare** | Create and edit images |
| **GPT Image 2.5 Sunburst** | Create and edit images |
| **GPT Image 2.6 Sunburst and Flare** | Create and edit images, including PNG, JPEG, WebP, GIF and SVG files |
| **Nano Banana 2** | Create and edit images |
| **Nano Banana Pro** | Create and edit images |
| **Nano Banana 3** | Generate and edit images, split scenes into layers, cut out objects, and upscale stills |

### Video models

| Model | What you can do |
| --- | --- |
| **Seedance 2.0 Standard** | Make videos from text or images, set first/last frames, and guide results with image, video or audio references |
| **Seedance 2.0 Fast** | Make videos from text or images, set first/last frames, and guide results with image, video or audio references |
| **Seedance 2.0 Mini** | Make videos from text or images, set first/last frames, and guide results with image, video or audio references |
| **Seedance 2.5** | Make videos from text or images, set first/last frames, and guide results with image, video or audio references |
| **Kling 2.6** | Make videos from text or images, or guide movement with a reference video |
| **Kling 3.0** | Make videos from text or images, choose an optional end frame, or guide movement with a reference video |
| **Kling 3.0 Turbo** | Animate an image with an optional end frame |

### Audio models

| Model | What you can do |
| --- | --- |
| **Suno Music Generation** | Generate music in Graph Studio, preview and save tracks, then process audio locally |

Use Suno in Graph Studio. The main Studio workspace is for images and video.

### AI tools for text and images

Connect an optional AI provider to improve prompts, draft ideas, and help with text or images. The available models depend on the service you choose. KIE handles media generation separately.

| Provider | How to choose a model |
| --- | --- |
| **Codex Local** | Choose a model available through your Codex login |
| **OpenRouter** | The text or vision model selected in AI Settings |
| **Local OpenAI-compatible service** | Connect a compatible AI service running on your computer |

See [AI prompt tools](#ai-prompt-tools) for setup and supported uses. Media Assistant currently requires Codex Local.

GPT Image 2.6 shows estimated still-image costs for supported settings. Other requests show usage-based pricing. See the [pricing guide](docs/pricing-integration.md) for details.

Use **Models** for the current catalog and supported options, and **Pricing** for cost estimates. Pricing lists each model’s billing unit and base rate; expand a row for example totals in USD and credits, option adjustments, and source details. Recorded text-model usage appears below the catalog. Kie can change availability, rules, and credit costs; displayed prices are estimates and the final charge is determined by Kie.

Media Studio is not affiliated with Kie AI. The Kie links above are affiliate links that help support the project.

## Graph Studio (experimental)

Build the pipeline behind the result. Graph Studio connects prompts, references, AI models, previews, and saved outputs on a visual canvas.

- Chain image generation into video, reuse existing images, and connect Prompt Recipes or Media Presets to model runs.
- Turn shot plans into storyboards, create storyboard sheets, split image grids, and organize scenes with groups and notes.
- Trim, resize, and convert video; combine ordered clips with optional transitions; extract frames, audio, or metadata.
- Trim, convert, normalize, and inspect audio, including music created through Suno.
- Review cost estimates and errors, then save workflows locally or export templates for another installation.

Graph Studio and running Prompt Recipes within it are experimental. See the [node library](docs/graph-studio-node-library.md) for the available building blocks.

## Media Assistant (experimental)

Turn a creative brief into something you can review and build. Media Assistant can inspect your workflow, help develop characters and environments, organize storyboards and shots, propose graph changes, and help draft Media Presets and Prompt Recipes.

It keeps requests with their original workflow when you switch tabs. Returning or reloading restores saved replies or active progress and Stop controls. Failed requests retain their text and recovery options, and replies preserve creative details, numbering, line breaks, and literal snippets.

Graph proposals are reviewed before you apply them. Applying graph changes and starting a generation run are separate actions, so you can inspect the canvas and cost before proceeding.

Media Assistant is experimental and requires Codex installed and signed in on your computer. To enable it, add this line to Media Studio's `.env` settings file and restart the app:

```env
NEXT_PUBLIC_MEDIA_STUDIO_ASSISTANT_DEBUG=1
```

The Assistant in Graph Studio shows setup help until it is ready. Follow [Media Assistant setup](docs/media-assistant-setup.md) for instructions. You can generate media and build workflows yourself without Codex.

## AI prompt tools

Connect an optional AI service in **Settings → Connections**, then choose a model for each task in **Settings → AI Models**:

- **Codex Local** uses your local Codex login for prompt enhancement, Prompt Recipe drafting, and Graph prompt nodes.
- **OpenRouter** provides prompt enhancement and drafting, with recorded spending for supported prompt requests.
- **Local OpenAI-compatible services** let you use a compatible AI service running on your computer for supported prompt tasks.

Use these services for prompt work. KIE creates your images, videos, and music. See [Media Assistant setup](docs/media-assistant-setup.md) to get the Assistant ready.

## Shortcuts

| Input | Action |
| --- | --- |
| `G` | Open Projects |
| `N` | Open Graph Studio |
| `P` | Open Presets |
| `S` | Open Settings |
| `C` | Collapse/expand the Studio composer; toggle the console in Graph Studio |
| `M` | Minimize or restore Media Assistant in Graph Studio |
| `Cmd/Ctrl+Z` | Undo |
| Right-click empty Graph canvas | Open node search at the pointer |
| Drag between ports | Connect nodes |

[Full keyboard and mouse controls](docs/keyboard-mouse-controls.md)

## Guides

- [Start here](START_HERE.md)
- [macOS setup](docs/getting-started-mac.md) · [Windows setup](docs/getting-started-windows.md) · [Linux setup](docs/getting-started-linux.md)
- [Media Assistant setup](docs/media-assistant-setup.md) · [Media Assistant details](docs/media-assistant.md)
- [Graph node library](docs/graph-studio-node-library.md)
- [More setup options](docs/advanced-runtime.md) · [How pricing works](docs/pricing-integration.md)
- [What's new](docs/releases/v1.2.0.md) · [Update safely](docs/updating-and-rollback.md)

## License

Media Studio is source-available for non-commercial use under the terms in [LICENSE](LICENSE) and [ADDITIONAL_TERMS.md](ADDITIONAL_TERMS.md).

You may install it, run it, study it, modify it, and use it to make creative work for non-commercial purposes. Commercial use requires prior written approval. For commercial licensing, contact [@gateway on X](https://x.com/gateway).

AI coding assistants may be used to understand, debug, modify, or contribute to this project within the allowed license scope. They may not be used to copy substantial parts of this codebase into another project, train a model on it, or recreate it for redistribution without prior written permission.

# ShrinkMyPhoto

Client-side photo compressor that targets exact size limits (for example 20KB, 50KB, or 100KB) without sending your images to a server.

**Live:** [https://shrinkmyphoto.othrys.be](https://shrinkmyphoto.othrys.be)

## How it works

ShrinkMyPhoto runs entirely in your browser. You choose an image and target size; compression uses `createImageBitmap`, canvas, and native encoders on your device. There are **zero uploads** to an application backend, **no account** is required, and the app does not use **tracking cookies**. Optional anonymous, cookieless page-view statistics may be configured separately on the hosted site; image bytes never leave the device for compression.

## Run locally

Requires Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

Other useful scripts: `npm run typecheck`, `npm test`, `npm run build` (output in `dist/`). On PowerShell, if `npm.ps1` is blocked, use `npm.cmd`.

## License

See [LICENSE](LICENSE) in this repository.
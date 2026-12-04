# Bubble Catcher — Play, Pop & Learn

A privacy-first, camera-controlled bubble game for young children.

## Product decisions

- Laptop/desktop and iPad: use that device's camera directly.
- TV or another camera-free screen: pair a phone or laptop camera; only hand positions are sent to the screen.
- Interaction: bubbles follow a detected hand briefly, then burst.
- Learning: English first; Marathi language pack later. Alphabet, numbers, colours, shapes, animals and everyday objects.
- Voice: friendly female-sounding English voice, using the best available local browser voice initially. Consistent recorded voice assets are planned for the learning release.
- No accounts, recording, analytics or video uploads.

## Requirements

- Node.js 20 or newer recommended.
- Recent Chrome or Edge.
- Webcam.
- Camera permission.
- `localhost` for development or HTTPS for deployment.

## Run locally

```bash
npm install
npm run dev
```

Open the localhost URL printed by Vite and press **Let's play!**. Grant camera permission.

## Build

```bash
npm run build
npm run preview
```

## Play modes

- Choose **Let's play!** to use the current device camera locally.
- Choose **Play on a TV** to show a temporary pairing code, then connect a phone or laptop camera at `/camera/`.
- Camera video and hand tracking stay on the camera device. The relay receives hand coordinates only, and room data expires automatically.

## Privacy

Camera frames are processed locally by the browser. The scaffold does not record or upload camera video. MediaPipe model/WASM assets are currently fetched from public CDNs; for offline/self-hosted deployment, vendor these assets locally before release.

# i-meme

Strike a pose in front of your webcam and i-meme shows the meme that matches it. Built with React, Vite and MediaPipe Holistic.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000 and allow camera access.

## How matching works

1. MediaPipe gives 33 body landmarks per frame.
2. `normalizePose` centers them on your shoulders and scales by shoulder width, so it doesn't matter where you stand or how far you are from the camera.
3. `poseDistance` compares nose, elbows, wrists and hips with each saved pose (RMS distance). Points the camera can't see are skipped.
4. The closest pose under the **Sensitivity** threshold wins.
5. A stabilizer only switches after a pose holds for a few frames, so the result doesn't flicker.

All of this lives in [`src/poseMatching.js`](src/poseMatching.js).

## Add a meme

1. Type a name and press **Record pose**, then hold the pose until the countdown ends. It is saved in your browser.
2. To ship it with the app, press **Copy JSON** on its card, paste it into [`src/poses.js`](src/poses.js) as a new export, put the image in `public/`, and add an entry to `PRESET_MEMES` in [`src/App.jsx`](src/App.jsx).

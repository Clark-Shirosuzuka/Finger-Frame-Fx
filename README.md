# Finger Frame FX

A browser-based camera effects playground that uses hand/finger tracking
to control visual effects and a tracked shape in real time.

## Features

-   Real-time camera hand/finger tracking
-   Fingertip-following tracked shape
-   Gesture-controlled effects
-   Custom gesture-to-effect mapping
-   Open Palm, Victory, Middle Finger, Four Finger and other gestures
-   Pinky shortcut to clear the display
-   Pinky + Ring shortcut to restore the display
-   Two-hand FX control
-   Media inside the tracked shape
-   Add and remove image/video media
-   Photo capture with preview and save
-   Video recording with MP4 result UI and video preview
-   Capture timer
-   Effect-change indicators
-   Experimental FX controls
-   Reset settings without restarting the camera/page
-   Mobile-friendly dark/neon interface
-   Built-in Tutorial / Guide

## Running locally

This is a static web application. No build step or backend is required.

You can serve the project directory with any static HTTP server. A local
HTTP/HTTPS server is recommended because camera access normally requires
a secure context (`https://` or `localhost`).

Example:

``` bash
npx serve .
```

Then open the local address shown by the server.

## Netlify deployment

The project can be deployed directly as a static site.

-   Publish directory: `.`
-   Build command: none
-   No server-side runtime is required

## GitHub

Keep the project files in the repository root, including:

``` text
index.html
css/
js/
```
## Browser requirements

Use a modern browser with:

-   Camera permission support
-   WebRTC / `getUserMedia`
-   Canvas support
-   Media recording support
-   JavaScript enabled

Camera access may require HTTPS when hosted online.

## Project structure

``` text
.
├── index.html
├── css/
│   └── style.css
└── js/
    ├── app.js
    ├── effects.js
    ├── media.js
    ├── recorder.js
    └── tracking.js
```

## Version

**V7.28 --- Recording Preview Fix**

This version includes the final recording-result UI fix: photos use an
image preview and `SAVE PHOTO`, while recorded videos use a video
preview and `SAVE VIDEO`.

## License

Finger Frame FX is licensed under the **MIT License**.

You are free to use, copy, modify, publish, distribute, sublicense, and
sell copies of the project, subject to the terms of the MIT License.

See the [`LICENSE`](LICENSE) file for the complete license text.

### Third-party components

The MIT License applies to the original Finger Frame FX project code.
Any third-party libraries, models, assets, fonts, icons, or other
components included or referenced by the project may have their own
licenses and remain subject to those licenses. Check the relevant
component's license before redistributing it.

## Made with ❤ by Shirosuzuka.
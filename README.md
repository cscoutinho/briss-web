# Briss Web ✂️📄

**Briss Web** is a modern, high-performance, in-browser visual PDF multi-crop and page-slicing application inspired by the classic desktop [Briss](http://briss.sourceforge.net/) utility.

It operates **100% client-side** using WebAssembly and HTML5 Canvas compositing—no file uploads, no servers, and complete privacy for sensitive documents.

---

## ✨ Features

- **Visual Alpha-Composited Overlays:** Ghost-layer all pages in a cluster on top of each other to define bounding boxes that guarantee zero text truncation.
- **Intelligent Parity-Separated Anomaly Clustering:**
  - Automatically isolates **Wide Pages** with figures, diagrams, drawings, and tables from regular body text.
  - Detects **Narrow Pages** (title pages, half-titles, abstracts).
  - Groups **Odd Pages** and **Even Pages** independently, respecting asymmetric book gutter margins.
- **Interactive Multi-Box Cropping:**
  - Create, resize, drag, snap, and delete multiple crop regions per cluster.
  - **2-Column Split:** Instantly cut double-column academic papers into linear, single-column reading streams.
  - **2-Row Split:** Divide landscape or dual-page slides cleanly.
  - **Auto-Snap Bounding Box:** Snaps crop rectangles directly to actual ink/text boundaries.
- **Pre-Load Exclude Pages Dialog:**
  - Exclude covers, blank pages, and appendices before heavy processing begins.
  - Excluded pages are preserved in 100% original dimensions during export.
- **Lossless Export:**
  - Powered by [`pdf-lib`](https://pdf-lib.js.org/) to rewrite `CropBox`, `MediaBox`, `BleedBox`, and `TrimBox` losslessly without rasterizing or losing vector quality.
- **Keyboard Shortcuts & Desktop Ergonomics:**
  - `Ctrl+O`: Open PDF file.
  - `Ctrl+S`: Crop & Export PDF.
  - `Ctrl+P`: Instant live preview of cropped output.
  - `Delete` / `Backspace`: Remove selected box.
  - `+` / `-`: Zoom in/out.

---

## 🚀 Getting Started

### Prerequisites
- Node.js (v18+)
- npm or pnpm

### Installation

```bash
# Clone the repository
git clone https://github.com/<your-username>/briss-web.git
cd briss-web

# Install dependencies
npm install

# Start local development server
npm run dev
```

The application will be available at `http://localhost:5173/`.

### Production Build

```bash
npm run build
```

The static bundle will be built in the `dist/` directory, ready for deployment on GitHub Pages, Cloudflare Pages, Vercel, or Netlify.

---

## 🛠️ Technology Stack

- **Framework:** [React 19](https://react.dev/) + [Vite](https://vite.dev/)
- **PDF Rendering & Parsing:** [PDF.js](https://mozilla.github.io/pdf.js/)
- **Lossless PDF Manipulation:** [pdf-lib](https://pdf-lib.js.org/)
- **Icons:** [lucide-react](https://lucide.dev/)
- **Confetti Celebration:** [canvas-confetti](https://www.npmjs.com/package/canvas-confetti)

---

## 📄 License

MIT License. Free and open source.

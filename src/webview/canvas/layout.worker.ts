// FR-B1.5 — ELK layout in a Web Worker. In a worker context the ELK worker script installs its own
// message dispatcher (`self.onmessage`); the main thread talks to it through `elkjs/lib/elk-api`.
import 'elkjs/lib/elk-worker.min.js';

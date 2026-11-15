import { enumerateWidePreSolve } from '../src/presearch.mjs';

self.onmessage = ({ data }) => {
  try {
    const options = { ...data.options, faces: data.options.faces ? new Set(data.options.faces) : null };
    self.postMessage(enumerateWidePreSolve(data.root, options));
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
};

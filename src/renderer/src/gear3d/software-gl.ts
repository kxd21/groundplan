// Spot WebGL that is drawn by the processor instead of a graphics card.
import type * as THREE from 'three';

/** True when WebGL is drawn in software (SwiftShader, llvmpipe, Microsoft Basic Render). */
export function softwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

/**
 * Hand a closed view's WebGL context back to the browser. It keeps only a few
 * alive and drops the oldest when a new one is made, which may be a live view.
 * Only once the canvas has left the page: React may reuse the same canvas (a
 * new item, a re-run effect), and its context must stay usable then.
 */
export function releaseContext(renderer: THREE.WebGLRenderer, canvas: HTMLCanvasElement): void {
  setTimeout(() => {
    if (!canvas.isConnected) renderer.forceContextLoss();
  }, 0);
}

import * as THREE from 'three';

export class GameRenderer {
  readonly gl: THREE.WebGLRenderer;
  /** True when the browser is rendering WebGL on the CPU (no usable GPU). */
  readonly software: boolean;
  private scale = 100;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.autoClear = false;
    const ctx = this.gl.getContext();
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    this.software = /swiftshader|basic render|llvmpipe|softpipe|warp|software/i.test(name);
    this.setScale(100);
  }

  /** `maxRatio`: cap for high-DPI screens (higher presets allow sharper rendering). */
  setScale(percent: number, maxRatio = 1.5): void {
    this.scale = percent;
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio, maxRatio) * (percent / 100));
    this.resize();
  }

  resize(): void { this.gl.setSize(window.innerWidth, window.innerHeight, false); }

  get aspect(): number { return window.innerWidth / window.innerHeight; }
  get renderScale(): number { return this.scale; }

  /** Main scene, then (optionally) the viewmodel on a cleared depth buffer so guns never clip into walls. */
  render(scene: THREE.Scene, camera: THREE.Camera, viewmodel?: { scene: THREE.Scene; camera: THREE.Camera }): void {
    this.gl.clear();
    this.gl.render(scene, camera);
    if (viewmodel) { this.gl.clearDepth(); this.gl.render(viewmodel.scene, viewmodel.camera); }
  }
}

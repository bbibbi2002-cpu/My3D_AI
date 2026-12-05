/**
 * My3D AI — Phase 2: Professional Three.js 3D Model Viewer
 * Supports GLB, GLTF, OBJ, STL loading, Android touch OrbitControls,
 * live geometry stats, material/lighting controls, transforms, and real GLB export.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const BG_PRESETS = [
  { label: 'Editor Dark', color: '#10121c' },
  { label: 'Deep Space', color: '#060a16' },
  { label: 'Slate Studio', color: '#1e293b' },
  { label: 'Light Neutral', color: '#cbd5e1' },
];

export const SUPPORTED_3D_EXTS = new Set(['glb', 'gltf', 'obj', 'stl']);

export class ModelViewer3D {
  constructor(canvasHost, callbacks = {}) {
    this.host = canvasHost;
    this.callbacks = callbacks;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.ambientLight = null;
    this.dirLight = null;
    this.rimLight = null;
    this.gridHelper = null;

    this.modelPivot = null; // Wrapper group for transforms
    this.currentRoot = null;
    this.currentMeta = null;

    this.wireframe = false;
    this.meshVisible = true;
    this.showGrid = true;
    this.autoRotate = false;
    this.bgIndex = 0;

    this._animFrameId = 0;
    this._resizeObserver = null;
    this._destroyed = false;

    this._initRenderer();
  }

  _initRenderer() {
    try {
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color('#10121c');

      const w = Math.max(this.host.clientWidth, 320);
      const h = Math.max(this.host.clientHeight, 360);

      this.camera = new THREE.PerspectiveCamera(45, w / h, 0.05, 500);
      this.camera.position.set(3.2, 2.2, 3.6);

      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.1;

      this.renderer.domElement.style.display = 'block';
      this.renderer.domElement.style.width = '100%';
      this.renderer.domElement.style.height = '100%';
      this.renderer.domElement.style.touchAction = 'none';

      this.host.innerHTML = '';
      this.host.appendChild(this.renderer.domElement);

      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.07;
      this.controls.enablePan = true;
      this.controls.enableZoom = true;
      this.controls.autoRotate = this.autoRotate;
      this.controls.autoRotateSpeed = 1.6;
      this.controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };

      // Lighting
      this.ambientLight = new THREE.AmbientLight(0xffffff, 1.1);
      this.scene.add(this.ambientLight);

      this.dirLight = new THREE.DirectionalLight(0xffffff, 2.0);
      this.dirLight.position.set(5, 8, 6);
      this.scene.add(this.dirLight);

      this.rimLight = new THREE.DirectionalLight(0x7568ff, 0.9);
      this.rimLight.position.set(-6, 4, -5);
      this.scene.add(this.rimLight);

      // Grid
      this.gridHelper = new THREE.GridHelper(12, 24, 0x7568ff, 0x262b40);
      this.gridHelper.position.y = 0;
      this.scene.add(this.gridHelper);

      // Transform pivot
      this.modelPivot = new THREE.Group();
      this.scene.add(this.modelPivot);

      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.host);

      this._animate();
    } catch (err) {
      this.callbacks.onError?.(
        `WebGL initialization failed: ${err?.message || 'Your browser or device may not support WebGL.'}`
      );
    }
  }

  _animate() {
    if (this._destroyed) return;
    this._animFrameId = requestAnimationFrame(() => this._animate());
    if (this.controls) this.controls.update();
    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  resize() {
    if (!this.host || !this.renderer || !this.camera) return;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  disposeModel() {
    if (!this.currentRoot) return;
    this.currentRoot.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (!m) return;
          ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((k) => {
            if (m[k]) m[k].dispose();
          });
          m.dispose();
        });
      }
    });
    this.modelPivot.remove(this.currentRoot);
    this.currentRoot = null;
    this.currentMeta = null;
  }

  async loadFile(file, displayName = '') {
    if (!file) return;
    const filename = file.name || `${displayName || 'model'}.glb`;
    const ext = (filename.split('.').pop() || '').toLowerCase();

    if (!SUPPORTED_3D_EXTS.has(ext)) {
      this.callbacks.onError?.(
        `Unsupported 3D file format ".${ext}". Please upload GLB, GLTF, OBJ, or STL.`
      );
      return;
    }

    this.callbacks.onLoading?.(true, `Loading ${filename}...`);
    const objectUrl = URL.createObjectURL(file);

    try {
      let loadedObject;
      if (ext === 'glb' || ext === 'gltf') {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(objectUrl);
        loadedObject = gltf.scene;
      } else if (ext === 'obj') {
        const loader = new OBJLoader();
        loadedObject = await loader.loadAsync(objectUrl);
      } else if (ext === 'stl') {
        const loader = new STLLoader();
        const geometry = await loader.loadAsync(objectUrl);
        geometry.computeVertexNormals();
        const material = new THREE.MeshStandardMaterial({
          color: 0xb8c1ec,
          roughness: 0.45,
          metalness: 0.25,
        });
        loadedObject = new THREE.Mesh(geometry, material);
      }

      this.disposeModel();
      this.resetTransforms();

      // Ensure every mesh has a standard material and preserves vertex colors
      loadedObject.traverse((child) => {
        if (child.isMesh) {
          if (!child.material) {
            child.material = new THREE.MeshStandardMaterial({
              color: 0xcbd5e1,
              roughness: 0.48,
              metalness: 0.2,
            });
          }
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m) => {
            if (child.geometry?.attributes?.color) {
              m.vertexColors = true;
            }
            m.wireframe = this.wireframe;
          });
          child.visible = this.meshVisible;
        }
      });

      // Normalize initial placement onto grid
      const rawBox = new THREE.Box3().setFromObject(loadedObject);
      const rawSize = rawBox.getSize(new THREE.Vector3());
      const rawCenter = rawBox.getCenter(new THREE.Vector3());
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.0001);
      const normScale = 2.4 / maxDim;

      loadedObject.scale.setScalar(normScale);
      loadedObject.position.set(
        -rawCenter.x * normScale,
        -rawBox.min.y * normScale,
        -rawCenter.z * normScale
      );

      this.modelPivot.add(loadedObject);
      this.currentRoot = loadedObject;

      this.fitCameraToModel();

      const stats = this.computeModelStats(
        displayName || filename.replace(/\.[^.]+$/, ''),
        ext.toUpperCase(),
        file.size
      );
      this.currentMeta = stats;
      this.callbacks.onLoaded?.(stats);
    } catch (err) {
      this.callbacks.onError?.(
        `Failed to parse ${filename}. For .gltf files with external .bin/textures, export as self-contained .glb. (${err?.message || 'Loader error'})`
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      this.callbacks.onLoading?.(false, '');
    }
  }

  computeModelStats(name, format, fileSizeBytes) {
    let meshes = 0;
    let vertices = 0;
    let triangles = 0;
    const matSet = new Set();

    if (this.currentRoot) {
      this.currentRoot.traverse((obj) => {
        if (obj.isMesh && obj.geometry) {
          meshes += 1;
          const pos = obj.geometry.attributes?.position;
          if (pos) vertices += pos.count;
          if (obj.geometry.index) {
            triangles += Math.floor(obj.geometry.index.count / 3);
          } else if (pos) {
            triangles += Math.floor(pos.count / 3);
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if (m) matSet.add(m.uuid);
          });
        }
      });
    }

    const box = this.modelPivot ? new THREE.Box3().setFromObject(this.modelPivot) : new THREE.Box3();
    const size = box.getSize(new THREE.Vector3());

    return {
      name,
      format,
      fileSizeBytes,
      meshes,
      vertices,
      triangles,
      materials: matSet.size,
      dimensions: `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}`,
    };
  }

  // Camera & Toolbar Actions
  fitCameraToModel() {
    if (!this.camera || !this.controls) return;
    if (!this.currentRoot) {
      this.resetCamera();
      return;
    }
    const box = new THREE.Box3().setFromObject(this.modelPivot);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1);
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = (maxDim / (2 * Math.tan(fov / 2))) * 1.65;

    this.camera.position.set(center.x + dist * 0.65, center.y + dist * 0.45, center.z + dist * 0.85);
    this.controls.target.copy(center);
    this.controls.update();
  }

  resetCamera() {
    if (!this.camera || !this.controls) return;
    this.camera.position.set(3.2, 2.2, 3.6);
    this.controls.target.set(0, 1.0, 0);
    this.controls.update();
  }

  zoomBy(factor) {
    if (!this.camera || !this.controls) return;
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    dir.multiplyScalar(factor);
    const len = dir.length();
    if (len > 0.4 && len < 80) {
      this.camera.position.copy(this.controls.target).add(dir);
      this.controls.update();
    }
  }

  rotateStepY(degrees = 45) {
    if (!this.modelPivot) return;
    this.modelPivot.rotation.y += THREE.MathUtils.degToRad(degrees);
  }

  toggleAutoRotate() {
    this.autoRotate = !this.autoRotate;
    if (this.controls) this.controls.autoRotate = this.autoRotate;
    return this.autoRotate;
  }

  toggleGrid() {
    this.showGrid = !this.showGrid;
    if (this.gridHelper) this.gridHelper.visible = this.showGrid;
    return this.showGrid;
  }

  toggleWireframe() {
    this.wireframe = !this.wireframe;
    if (this.currentRoot) {
      this.currentRoot.traverse((c) => {
        if (c.isMesh && c.material) {
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach((m) => { m.wireframe = this.wireframe; });
        }
      });
    }
    return this.wireframe;
  }

  setMeshVisibility(visible) {
    this.meshVisible = Boolean(visible);
    if (this.currentRoot) {
      this.currentRoot.traverse((c) => {
        if (c.isMesh) c.visible = this.meshVisible;
      });
    }
    return this.meshVisible;
  }

  setMaterialColor(hexColor) {
    if (!this.currentRoot) return;
    const color = new THREE.Color(hexColor);
    this.currentRoot.traverse((c) => {
      if (c.isMesh && c.material) {
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        mats.forEach((m) => {
          if (m.color) m.color.copy(color);
        });
      }
    });
  }

  setAmbientIntensity(val) {
    if (this.ambientLight) this.ambientLight.intensity = Number(val);
  }

  setDirectionalIntensity(val) {
    if (this.dirLight) this.dirLight.intensity = Number(val);
  }

  setBackgroundColor(hex) {
    if (this.scene) this.scene.background = new THREE.Color(hex);
  }

  cycleBackground() {
    this.bgIndex = (this.bgIndex + 1) % BG_PRESETS.length;
    const preset = BG_PRESETS[this.bgIndex];
    this.setBackgroundColor(preset.color);
    return preset;
  }

  // Transform Controls
  setPosition(x, y, z) {
    if (this.modelPivot) this.modelPivot.position.set(Number(x), Number(y), Number(z));
  }

  setRotationDeg(x, y, z) {
    if (this.modelPivot) {
      this.modelPivot.rotation.set(
        THREE.MathUtils.degToRad(Number(x)),
        THREE.MathUtils.degToRad(Number(y)),
        THREE.MathUtils.degToRad(Number(z))
      );
    }
  }

  setScale(x, y, z) {
    if (this.modelPivot) {
      this.modelPivot.scale.set(
        Math.max(0.05, Number(x)),
        Math.max(0.05, Number(y)),
        Math.max(0.05, Number(z))
      );
    }
  }

  centerModel() {
    if (!this.modelPivot) return;
    this.modelPivot.position.set(0, 0, 0);
    this.fitCameraToModel();
  }

  resetTransforms() {
    if (!this.modelPivot) return;
    this.modelPivot.position.set(0, 0, 0);
    this.modelPivot.rotation.set(0, 0, 0);
    this.modelPivot.scale.set(1, 1, 1);
  }

  // Real GLB Export
  exportGLB() {
    return new Promise((resolve, reject) => {
      if (!this.currentRoot) {
        reject(new Error('No 3D model loaded to export.'));
        return;
      }
      const exporter = new GLTFExporter();
      exporter.parse(
        this.modelPivot,
        (result) => {
          if (result instanceof ArrayBuffer) {
            const blob = new Blob([result], { type: 'model/gltf-binary' });
            const safeName = (this.currentMeta?.name || 'my3d_model').replace(/[^a-zA-Z0-9_-]/g, '_');
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${safeName}.glb`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1500);
            resolve({ filename: `${safeName}.glb`, size: blob.size });
          } else {
            reject(new Error('GLTFExporter returned unexpected non-binary output.'));
          }
        },
        (error) => reject(new Error(error?.message || 'GLB export failed.')),
        { binary: true }
      );
    });
  }

  destroy() {
    this._destroyed = true;
    cancelAnimationFrame(this._animFrameId);
    this.disposeModel();
    this._resizeObserver?.disconnect();
    this.controls?.dispose();
    this.renderer?.dispose();
  }
}

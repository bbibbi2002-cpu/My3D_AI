/**
 * My3D AI — Main Frontend Controller (Phase 1 + Phase 2 Three.js 3D Viewer Integration)
 */

import {
  checkBackendHealth,
  getBackendUrl,
  setBackendUrl,
  submitImageTo3D,
  submitTextTo3D,
  submitTextureGeneration,
} from './api.js';
import {
  deleteLibraryModel,
  formatBytes,
  listLibraryModels,
  renameLibraryModel,
  saveModelToLibrary,
} from './library.js';
import { ModelViewer3D, SUPPORTED_3D_EXTS } from './viewer.js';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

let selectedImageFile = null;
let viewer = null;

function setFeedback(el, message, type = 'warn') {
  el.textContent = message;
  el.className = `alert alert-${type}`;
  el.classList.remove('hidden');
}

function switchView(viewId) {
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${viewId}`);
  });
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });
  document.querySelectorAll('.bottom-nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });
  if (viewId === 'viewer' && viewer) {
    requestAnimationFrame(() => viewer.resize());
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function refreshBackendStatus() {
  const pill = document.getElementById('backendStatusPill');
  const text = document.getElementById('backendStatusText');
  const status = await checkBackendHealth();
  pill.classList.toggle('online', status.online);
  text.textContent = status.online ? 'AI Backend: Online' : 'AI Backend: Not Configured';
  return status;
}

function updateModelInfoPanel(stats) {
  document.getElementById('infoName').textContent = stats.name;
  document.getElementById('infoFormat').textContent = stats.format;
  document.getElementById('infoSize').textContent = formatBytes(stats.fileSizeBytes);
  document.getElementById('infoMeshes').textContent = stats.meshes.toLocaleString();
  document.getElementById('infoVertices').textContent = stats.vertices.toLocaleString();
  document.getElementById('infoTriangles').textContent = stats.triangles.toLocaleString();
  document.getElementById('infoMaterials').textContent = stats.materials.toLocaleString();
  document.getElementById('infoBounds').textContent = stats.dimensions;
  document.getElementById('btnViewerExportGlb').disabled = false;
  document.getElementById('viewerEmptyOverlay').classList.add('hidden');
}

function resetTransformInputs() {
  const defaults = {
    posX: 0, posY: 0, posZ: 0,
    rotX: 0, rotY: 0, rotZ: 0,
    sclX: 1, sclY: 1, sclZ: 1,
  };
  Object.entries(defaults).forEach(([k, val]) => {
    document.getElementById(`${k}Range`).value = val;
    document.getElementById(`${k}Num`).value = val;
  });
}

async function renderLibrary() {
  const grid = document.getElementById('libraryGrid');
  const empty = document.getElementById('libraryEmpty');
  const countEl = document.getElementById('homeLibraryCount');
  const query = (document.getElementById('librarySearch').value || '').trim().toLowerCase();
  const sort = document.getElementById('librarySort').value;

  const all = await listLibraryModels();
  countEl.textContent = String(all.length);

  const items = all.filter((m) => m.name.toLowerCase().includes(query) || m.format.includes(query));
  items.sort((a, b) => (sort === 'oldest' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt));

  grid.innerHTML = '';
  empty.classList.toggle('hidden', items.length > 0);

  items.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'library-card';
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <strong style="font-size:0.92rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${item.name}</strong>
        <span class="chip" style="margin:0;">.${item.format.toUpperCase()}</span>
      </div>
      <div style="font-size:0.76rem; color:var(--text-secondary);">
        ${formatBytes(item.size)} • ${new Date(item.createdAt).toLocaleDateString()}
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:6px;">
        <button type="button" class="btn btn-secondary" data-action="view" style="padding:7px 10px; font-size:0.78rem;">Open in 3D</button>
        <button type="button" class="btn btn-secondary" data-action="rename" style="padding:7px 10px; font-size:0.78rem;">Rename</button>
        <button type="button" class="btn btn-secondary" data-action="download" style="padding:7px 10px; font-size:0.78rem;">Download</button>
        <button type="button" class="btn btn-danger" data-action="delete" style="padding:7px 10px; font-size:0.78rem;">Delete</button>
      </div>
    `;

    card.querySelector('[data-action="view"]').addEventListener('click', async () => {
      switchView('viewer');
      const fileObj = new File([item.blob], item.filename || `${item.name}.${item.format}`);
      await viewer.loadFile(fileObj, item.name);
      resetTransformInputs();
    });

    card.querySelector('[data-action="rename"]').addEventListener('click', async () => {
      const next = prompt('Rename 3D project:', item.name);
      if (next && next.trim()) {
        await renameLibraryModel(item.id, next);
        renderLibrary();
      }
    });

    card.querySelector('[data-action="download"]').addEventListener('click', () => {
      const url = URL.createObjectURL(item.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${item.name}.${item.format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    card.querySelector('[data-action="delete"]').addEventListener('click', async () => {
      await deleteLibraryModel(item.id);
      renderLibrary();
    });

    grid.appendChild(card);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-view]').forEach((el) => {
    el.addEventListener('click', () => switchView(el.dataset.view));
  });

  // Phase 2: Initialize Real Three.js Viewer
  const viewerFeedback = document.getElementById('viewerFeedback');
  const loadingOverlay = document.getElementById('viewerLoadingOverlay');
  const loadingText = document.getElementById('viewerLoadingText');

  viewer = new ModelViewer3D(document.getElementById('viewerCanvasHost'), {
    onLoading(active, msg) {
      loadingOverlay.classList.toggle('hidden', !active);
      if (msg) loadingText.textContent = msg;
    },
    onLoaded(stats) {
      updateModelInfoPanel(stats);
      viewerFeedback.classList.add('hidden');
    },
    onError(msg) {
      setFeedback(viewerFeedback, msg, 'error');
    },
  });

  async function importIntoViewer(file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!SUPPORTED_3D_EXTS.has(ext)) {
      setFeedback(viewerFeedback, `Unsupported format ".${ext}". Use GLB, GLTF, OBJ, or STL.`, 'error');
      return;
    }
    await viewer.loadFile(file);
    resetTransformInputs();
    await saveModelToLibrary(file);
    renderLibrary();
  }

  // Drag & Drop onto 3D viewport
  const viewerStage = document.getElementById('viewerStage');
  viewerStage.addEventListener('dragover', (e) => {
    e.preventDefault();
    viewerStage.style.outline = '2px dashed #7568ff';
  });
  viewerStage.addEventListener('dragleave', () => {
    viewerStage.style.outline = 'none';
  });
  viewerStage.addEventListener('drop', (e) => {
    e.preventDefault();
    viewerStage.style.outline = 'none';
    importIntoViewer(e.dataTransfer.files?.[0]);
  });

  const viewerFileInput = document.getElementById('viewerFileInput');
  document.getElementById('btnViewerImport').addEventListener('click', () => viewerFileInput.click());
  viewerFileInput.addEventListener('change', (e) => {
    importIntoViewer(e.target.files?.[0]);
    viewerFileInput.value = '';
  });

  // Toolbar controls
  document.getElementById('btnViewerRotateStep').addEventListener('click', () => viewer.rotateStepY(45));
  document.getElementById('btnViewerZoomIn').addEventListener('click', () => viewer.zoomBy(0.8));
  document.getElementById('btnViewerZoomOut').addEventListener('click', () => viewer.zoomBy(1.25));
  document.getElementById('btnViewerFit').addEventListener('click', () => viewer.fitCameraToModel());
  document.getElementById('btnViewerResetCam').addEventListener('click', () => viewer.resetCamera());
  document.getElementById('btnViewerGrid').addEventListener('click', (e) => {
    e.currentTarget.classList.toggle('active', viewer.toggleGrid());
  });
  document.getElementById('btnViewerWireframe').addEventListener('click', (e) => {
    e.currentTarget.classList.toggle('active', viewer.toggleWireframe());
  });
  document.getElementById('btnViewerAutoRotate').addEventListener('click', (e) => {
    e.currentTarget.classList.toggle('active', viewer.toggleAutoRotate());
  });
  document.getElementById('btnViewerBg').addEventListener('click', (e) => {
    const preset = viewer.cycleBackground();
    document.getElementById('bgColorPicker').value = preset.color;
    e.currentTarget.textContent = `BG: ${preset.label}`;
  });
  document.getElementById('btnViewerFullscreen').addEventListener('click', () => {
    const card = document.getElementById('editorViewportCard');
    if (!document.fullscreenElement) card.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  });

  // Export GLB
  document.getElementById('btnViewerExportGlb').addEventListener('click', async () => {
    try {
      const res = await viewer.exportGLB();
      setFeedback(viewerFeedback, `Exported ${res.filename} (${formatBytes(res.size)}) successfully!`, 'info');
    } catch (err) {
      setFeedback(viewerFeedback, err.message, 'error');
    }
  });

  // Material & Lighting controls
  document.getElementById('matColorPicker').addEventListener('input', (e) => viewer.setMaterialColor(e.target.value));
  document.getElementById('bgColorPicker').addEventListener('input', (e) => viewer.setBackgroundColor(e.target.value));
  document.getElementById('chkMeshVisible').addEventListener('change', (e) => viewer.setMeshVisibility(e.target.checked));
  document.getElementById('ambientSlider').addEventListener('input', (e) => viewer.setAmbientIntensity(e.target.value));
  document.getElementById('dirSlider').addEventListener('input', (e) => viewer.setDirectionalIntensity(e.target.value));

  // Transform Controls (Position, Rotation, Scale)
  function bindTriple(prefix, applyFn) {
    const axes = ['X', 'Y', 'Z'];
    const syncAndApply = () => {
      applyFn(
        document.getElementById(`${prefix}XNum`).value,
        document.getElementById(`${prefix}YNum`).value,
        document.getElementById(`${prefix}ZNum`).value
      );
    };
    axes.forEach((axis) => {
      const r = document.getElementById(`${prefix}${axis}Range`);
      const n = document.getElementById(`${prefix}${axis}Num`);
      r.addEventListener('input', () => { n.value = r.value; syncAndApply(); });
      n.addEventListener('input', () => { r.value = n.value; syncAndApply(); });
    });
  }
  bindTriple('pos', (x, y, z) => viewer.setPosition(x, y, z));
  bindTriple('rot', (x, y, z) => viewer.setRotationDeg(x, y, z));
  bindTriple('scl', (x, y, z) => viewer.setScale(x, y, z));

  document.getElementById('btnCenterModel').addEventListener('click', () => {
    viewer.centerModel();
    ['X', 'Y', 'Z'].forEach((a) => {
      document.getElementById(`pos${a}Range`).value = 0;
      document.getElementById(`pos${a}Num`).value = 0;
    });
  });
  document.getElementById('btnResetTransforms').addEventListener('click', () => {
    viewer.resetTransforms();
    resetTransformInputs();
  });

  // Phase 1 Features (Preserved Intact): Text-to-3D, Image-to-3D, AI Texture, Library, Settings
  const textPromptInput = document.getElementById('textPromptInput');
  const textFeedback = document.getElementById('textTo3dFeedback');
  document.querySelectorAll('#examplePromptChips .chip').forEach((chip) => {
    chip.addEventListener('click', () => { textPromptInput.value = chip.dataset.prompt; });
  });
  document.getElementById('textTo3dForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const prompt = textPromptInput.value.trim();
    if (prompt.length < 5) {
      setFeedback(textFeedback, 'Please enter a descriptive 3D prompt (at least 5 characters).', 'error');
      return;
    }
    try {
      setFeedback(textFeedback, 'Submitting prompt to configured AI backend...', 'info');
      const res = await submitTextTo3D(prompt);
      setFeedback(textFeedback, `Job submitted (ID: ${res.job_id || 'ok'}).`, 'info');
    } catch (err) {
      setFeedback(textFeedback, err.message, 'warn');
    }
  });

  const imgGallery = document.getElementById('imageGalleryInput');
  const imgCamera = document.getElementById('imageCameraInput');
  const imgFeedback = document.getElementById('imageTo3dFeedback');
  function handleSelectedImage(file) {
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setFeedback(imgFeedback, 'Invalid format. Please choose JPG, JPEG, PNG, or WEBP.', 'error');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFeedback(imgFeedback, 'Image exceeds the 15 MB size limit.', 'error');
      return;
    }
    selectedImageFile = file;
    document.getElementById('imagePreviewEl').src = URL.createObjectURL(file);
    document.getElementById('imageMetaText').textContent = `${file.name} (${formatBytes(file.size)})`;
    document.getElementById('imagePlaceholder').classList.add('hidden');
    document.getElementById('imagePreviewBox').classList.remove('hidden');
    imgFeedback.classList.add('hidden');
  }
  const imgDropzone = document.getElementById('imageDropzone');
  imgDropzone.addEventListener('click', () => imgGallery.click());
  imgDropzone.addEventListener('dragover', (e) => e.preventDefault());
  imgDropzone.addEventListener('drop', (e) => { e.preventDefault(); handleSelectedImage(e.dataTransfer.files?.[0]); });
  document.getElementById('btnPickGallery').addEventListener('click', () => imgGallery.click());
  document.getElementById('btnPickCamera').addEventListener('click', () => imgCamera.click());
  imgGallery.addEventListener('change', (e) => handleSelectedImage(e.target.files?.[0]));
  imgCamera.addEventListener('change', (e) => handleSelectedImage(e.target.files?.[0]));
  document.getElementById('imageTo3dForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedImageFile) {
      setFeedback(imgFeedback, 'Please select a JPG, PNG, or WEBP image first.', 'error');
      return;
    }
    try {
      setFeedback(imgFeedback, 'Uploading image to configured AI backend...', 'info');
      const res = await submitImageTo3D(selectedImageFile);
      setFeedback(imgFeedback, `Job submitted (ID: ${res.job_id || 'ok'}).`, 'info');
    } catch (err) {
      setFeedback(imgFeedback, err.message, 'warn');
    }
  });

  const texModelInput = document.getElementById('textureModelInput');
  const texFeedback = document.getElementById('textureFeedback');
  texModelInput.addEventListener('change', () => {
    const f = texModelInput.files?.[0];
    document.getElementById('textureModelInfo').textContent = f ? `Selected: ${f.name} (${formatBytes(f.size)})` : '';
  });
  document.getElementById('textureForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = texModelInput.files?.[0];
    const prompt = document.getElementById('texturePromptInput').value.trim();
    if (!f) { setFeedback(texFeedback, 'Please upload a 3D model first.', 'error'); return; }
    if (prompt.length < 4) { setFeedback(texFeedback, 'Please describe the desired texture prompt.', 'error'); return; }
    try {
      setFeedback(texFeedback, 'Sending model & texture prompt to AI backend...', 'info');
      const res = await submitTextureGeneration(f, prompt);
      setFeedback(texFeedback, `Texture job started (ID: ${res.job_id || 'ok'}).`, 'info');
    } catch (err) {
      setFeedback(texFeedback, err.message, 'warn');
    }
  });

  const libraryImportInput = document.getElementById('libraryImportInput');
  document.getElementById('btnLibraryImport').addEventListener('click', () => libraryImportInput.click());
  libraryImportInput.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    await saveModelToLibrary(f);
    renderLibrary();
    libraryImportInput.value = '';
  });
  document.getElementById('librarySearch').addEventListener('input', renderLibrary);
  document.getElementById('librarySort').addEventListener('change', renderLibrary);

  const backendUrlInput = document.getElementById('backendUrlInput');
  const settingsFeedback = document.getElementById('settingsFeedback');
  backendUrlInput.value = getBackendUrl();
  document.getElementById('btnSaveSettings').addEventListener('click', async () => {
    setBackendUrl(backendUrlInput.value);
    const status = await refreshBackendStatus();
    setFeedback(settingsFeedback, status.online ? 'Backend URL saved and connected!' : `Saved. ${status.reason}`, status.online ? 'info' : 'warn');
  });
  document.getElementById('btnTestHealth').addEventListener('click', async () => {
    const status = await refreshBackendStatus();
    setFeedback(settingsFeedback, status.online ? 'Backend /api/health responded OK!' : status.reason, status.online ? 'info' : 'warn');
  });

  refreshBackendStatus();
  renderLibrary();
});

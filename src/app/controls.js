import { catalogControlServices } from './catalog.js';
import { StyleManager } from '../ui/composition.js';
import { GLOBE_VIEW } from '../locations.js';
import * as Cesium from 'cesium';
import { initCockpitCloudEffects } from '../cockpitCloudEffects.js';

/** Construct the existing controls and camera presentation. */
export function createApplicationControls({
  scene: { viewer, mapStackController, operations },
  loaderStatus,
  Controls = StyleManager,
  services,
  catalog,
  placeSearch,
  defer,
}) {
  // Initialize the style manager (post-processing, HUD, locations, share links)
  const styleManager = new Controls(viewer, {
    services: {
      ...services,
      ...operations.surface.controlServices,
      searchAndFlyTo: operations.searchAndFlyTo,
      fetchRegionalBrief: (...args) =>
        operations.requests.regional.getBrief(...args),
      ...catalogControlServices(catalog),
    },
    requestServices: operations.requests,
    mapStackController,
    placeSearch,
  });
  defer(() => styleManager.orbitController.stop());
  defer(() => styleManager.hud.destroy());
  defer(() => styleManager.dispose());
  // The previous multi-canvas weather compositor remains disabled. Cockpit
  // clouds use a separate, capped low-resolution GPU pass that never attaches
  // Cesium fog or post-process stages and is fully stopped in map mode.
  const weatherEffects = null;
  const cockpitCloudEffects = initCockpitCloudEffects(viewer, {
    weatherService: operations.requests.weather,
  });
  defer(() => cockpitCloudEffects?.destroy());

  // If no share link state, start at the full globe view, above India
  if (!styleManager.hasShareState) {
    loaderStatus.textContent = 'Initializing globe view...';
    // Set the camera to a full-earth globe view immediately (no animation)
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(
        GLOBE_VIEW.startLongitude,
        GLOBE_VIEW.startLatitude,
        GLOBE_VIEW.heightM,
      ),
      orientation: {
        heading: 0,
        pitch: Cesium.Math.toRadians(GLOBE_VIEW.pitchDeg),
        roll: 0,
      },
    });
  } else {
    loaderStatus.textContent = 'Restoring shared view...';
  }

  return { styleManager, weatherEffects, cockpitCloudEffects };
}

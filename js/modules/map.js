/* ========================================
   SKYPANEL RADAR LAB
   MAP MODULE

   Creates the dark base map (OpenFreeMap) with MapLibre.
   MapLibre is hosted in /vendor so the page doesn't depend on
   an outside library site.
======================================== */

// Requests sent, counted by service, for the diagnostics panel.
export const requestCounts = {};

function countRequest(url) {
    let host = "other";
    try {
        host = new URL(url).hostname;
    } catch (e) {}
    requestCounts[host] = (requestCounts[host] || 0) + 1;
}

export function createMap(options) {

    const map = new maplibregl.Map({
        container: options.container,
        style: "https://tiles.openfreemap.org/styles/dark",
        center: [options.longitude, options.latitude],
        zoom: options.zoom,
        interactive: options.interactive,
        attributionControl: { compact: true },
        fadeDuration: 0,

        // Count every request MapLibre makes (radar tiles, base map).
        transformRequest: (url) => {
            countRequest(url);
            return { url: url };
        }
    });

    if (options.interactive) {
        map.addControl(new maplibregl.NavigationControl(), "top-right");
    }

    return map;
}

// Radar goes under the map's labels (town names, roads) so they
// stay readable. Returns the first label layer's id.
export function firstLabelLayerId(map) {
    const layers = map.getStyle().layers || [];
    const label = layers.find(layer => layer.type === "symbol");
    return label ? label.id : undefined;
}


/* ========================================
   SKYPANEL RADAR LAB
   MAP MODULE
======================================== */

let radarMap = null;

const defaultLocation = {
    name: "Corning, New York",
    latitude: 42.1429,
    longitude: -77.0547
};

// Initialize the map
function initializeRadarMap() {

    const startLocation = window.radarLocation.latitude !== null
        ? window.radarLocation
        : defaultLocation;

    radarMap = new maplibregl.Map({
        container: "radarMap",
        style: "https://tiles.openfreemap.org/styles/dark",
        center: [
            startLocation.longitude,
            startLocation.latitude
        ],
        zoom: 8
    });

    radarMap.addControl(
        new maplibregl.NavigationControl(),
        "top-right"
    );

  radarMap.on("load", function() {
    console.log("Radar Lab map loaded successfully.");

    const log = document.getElementById("diagnosticLog");

    if (log) {
        log.textContent =
            "Map loaded successfully.\n" +
            "Location: " + startLocation.name;
    }
});

    radarMap.on("error", function(event) {
        console.error("Map error:", event.error);
    });
}

// Move map to selected location
window.addEventListener("radarLocationChanged", function() {

    if (!radarMap) return;

    radarMap.flyTo({
        center: [
            window.radarLocation.longitude,
            window.radarLocation.latitude
        ],
        zoom: 8,
        essential: true
    });

});

// Start the map when the page is ready
initializeRadarMap();
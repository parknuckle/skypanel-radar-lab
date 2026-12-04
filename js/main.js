/* ========================================
   SKYPANEL RADAR LAB
   MAIN: connects the map, the radar loop and the page

   Lab mode:    radar.skypanel.net
   Embed mode:  radar.skypanel.net/?embed=1&lat=42.14&lon=-77.05&zoom=7
                (what SkyPanel shows in its radar window)

   SkyPanel can move the radar without reloading it:
     radarIframe.contentWindow.postMessage(
       { type: "skypanel-radar-location", lat: 42.14, lon: -77.05, zoom: 7 }, "*")
======================================== */

import { providers, defaultProviderId } from "./modules/providers.js?v=0.2.0";
import { RadarLoop } from "./modules/radar.js?v=0.2.0";
import { createMap, firstLabelLayerId, requestCounts } from "./modules/map.js?v=0.2.0";

const $ = (id) => document.getElementById(id);

// ----------------------------------------
// Settings from the address (all optional)
// ----------------------------------------

const params = new URLSearchParams(location.search);
const embed = params.get("embed") === "1";

function number(value, fallback, min, max) {
    const n = parseFloat(value);
    if (!isFinite(n)) return fallback;
    return Math.min(Math.max(n, min), max);
}

const startLocation = {
    latitude: number(params.get("lat"), 42.1429, -90, 90),       // Corning, NY
    longitude: number(params.get("lon"), -77.0547, -180, 180)
};
const startZoom = number(params.get("zoom"), 7, 3, 10);
// Minutes between checks for new radar (testing: ?refresh=1).
const refreshMinutes = number(params.get("refresh"), 5, 1, 30);
const startProviderId = providers[params.get("provider")]
    ? params.get("provider")
    : defaultProviderId;

// ----------------------------------------
// Diagnostics log
// ----------------------------------------

const logLines = [];
const pageStart = Date.now();

function log(message) {
    const time = new Date().toLocaleTimeString([], {
        hour: "numeric", minute: "2-digit", second: "2-digit"
    });
    logLines.push(time + "  " + message);
    if (logLines.length > 80) logLines.shift();

    const box = $("diagnosticLog");
    if (box) {
        box.textContent = logLines.join("\n");
        box.scrollTop = box.scrollHeight;
    }
    console.log("[Radar Lab]", message);
}

// location.js logs through this too.
window.radarLabLog = log;

log("Radar Lab 0.2 starting (" + (embed ? "embed" : "lab") + " mode, refresh every " + refreshMinutes + " min).");

// ----------------------------------------
// Map + radar
// ----------------------------------------

const map = createMap({
    container: "radarMap",
    latitude: startLocation.latitude,
    longitude: startLocation.longitude,
    zoom: startZoom,
    interactive: !embed
});

let radar = null;

map.on("load", () => {

    log("Map loaded in " + ((Date.now() - pageStart) / 1000).toFixed(1) + " s.");

    radar = new RadarLoop(map, {
        provider: providers[startProviderId],
        beforeLayerId: firstLabelLayerId(map),
        stepMs: embed ? 800 : Number($("speed").value),
        refreshMinutes: refreshMinutes,
        onUpdate: render,
        log: log
    });

    $("provider").value = startProviderId;
    $("radarCredit").textContent = providers[startProviderId].attribution;

    radar.start();
});

map.on("error", (event) => {
    // Radar tile errors are counted by the loop; log map/style problems.
    if (event && event.sourceId && event.sourceId.indexOf("radar-") === 0) return;
    const message = event && event.error && (event.error.message || event.error.status);
    if (message) log("Map error: " + message);
});

// ----------------------------------------
// Moving the map
// ----------------------------------------

function moveTo(latitude, longitude, zoom) {
    const options = { center: [longitude, latitude] };
    if (isFinite(zoom)) options.zoom = zoom;
    map.jumpTo(options);
    // Radar covers the whole US, so no radar reload is needed.
}

// Lab: location search (location.js)
window.addEventListener("radarLocationChanged", () => {
    const place = window.radarLocation;
    if (place && isFinite(place.latitude) && isFinite(place.longitude)) {
        moveTo(place.latitude, place.longitude);
        log("Moved to " + place.name + ".");
    }
});

// Embed: SkyPanel tells us its location.
window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || data.type !== "skypanel-radar-location") return;

    const lat = parseFloat(data.lat);
    const lon = parseFloat(data.lon);
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;

    const zoom = parseFloat(data.zoom);
    moveTo(lat, lon, isFinite(zoom) ? Math.min(Math.max(zoom, 3), 10) : undefined);
    log("Location from SkyPanel: " + lat.toFixed(3) + ", " + lon.toFixed(3) + ".");
});

// ----------------------------------------
// Lab controls
// ----------------------------------------

$("playButton").addEventListener("click", () => radar && radar.play());
$("pauseButton").addEventListener("click", () => radar && radar.pause());

$("timeline").addEventListener("input", (event) => {
    if (!radar) return;
    radar.pause();
    radar.showFrame(Number(event.target.value));
});

$("speed").addEventListener("change", (event) => {
    if (radar) radar.setSpeed(Number(event.target.value));
});

$("zoom").addEventListener("change", (event) => {
    map.easeTo({ zoom: Number(event.target.value) });
});
$("zoom").value = String(Math.round(startZoom));

$("provider").addEventListener("change", (event) => {
    const provider = providers[event.target.value];
    if (!provider || !radar) return;
    $("radarCredit").textContent = provider.attribution;
    radar.setProvider(provider);
});

// ----------------------------------------
// Page display
// ----------------------------------------

function clockTime(iso) {
    return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function minutesAgo(ms) {
    return Math.round((Date.now() - ms) / 60000);
}

function radarRequestCount() {
    let total = 0;
    Object.keys(requestCounts).forEach(host => {
        if (host.indexOf("opengeo.ncep.noaa.gov") !== -1 || host.indexOf("mesonet") !== -1) {
            total += requestCounts[host];
        }
    });
    // Plus the time-list checks.
    if (radar) total += radar.stats.refreshes + radar.stats.failedRefreshes;
    return total;
}

// Request count when the first full radar loop finished loading.
let firstLoad = null;

function render() {

    if (!radar) return;

    const frames = radar.frames;
    const current = radar.currentTime();
    const newest = radar.newestTime();
    const newestAge = newest ? minutesAgo(Date.parse(newest)) : null;
    const stale = newestAge === null || newestAge > 20;

    // Time label on the map (both modes).
    const label = $("radarTime");
    if (current) {
        const isNewest = current === newest;
        label.textContent = clockTime(current) + (isNewest ? "  ·  Latest" : "");
        label.classList.toggle("is-latest", isNewest);
    }
    label.classList.toggle("is-stale", stale && !!newest);
    if (stale && newest) {
        label.textContent = "Radar delayed · " + clockTime(newest);
    }

    if (embed) return;

    // Frame counter and timeline.
    const index = frames.findIndex(f => f.time === current);
    $("frameCount").textContent =
        (index + 1) + " / " + frames.length + " FRAMES";
    $("timeline").max = String(Math.max(frames.length - 1, 0));
    if (index >= 0) $("timeline").value = String(index);

    // Status panel.
    const s = radar.stats;
    $("providerStatus").textContent = radar.provider.name;

    const connected = s.refreshes > 0 && !s.lastError;
    $("connectionStatus").textContent = connected ? "Connected" : (s.lastError ? "Retrying" : "Connecting");
    $("connectionStatus").className = connected ? "" : "muted";

    $("framesStatus").textContent = radar.readyCount() + " of " + frames.length;
    $("newestStatus").textContent = newest ? clockTime(newest) + " (" + newestAge + " min)" : "–";
    $("refreshStatus").textContent = s.lastRefresh
        ? minutesAgo(s.lastRefresh) + " min ago (#" + s.refreshes + ")"
        : "–";

    const runMinutes = Math.max((Date.now() - pageStart) / 60000, 0.01);
    const requests = radarRequestCount();

    // Steady-state rate: requests since the first full load,
    // shown once there are 10 minutes of data to go on.
    if (s.refreshes >= 1 && radar.readyCount() === frames.length && !firstLoad) {
        firstLoad = { at: Date.now(), requests: requests };
    }
    let rate = "measuring…";
    if (firstLoad && Date.now() - firstLoad.at >= 10 * 60000) {
        const mins = (Date.now() - firstLoad.at) / 60000;
        rate = Math.round((requests - firstLoad.requests) / mins * 60) + "/hr";
    }
    $("requestsStatus").textContent = requests + " (" + rate + ")";
    $("errorsStatus").textContent = String(s.tileErrors);

    const hours = Math.floor(runMinutes / 60);
    $("uptimeStatus").textContent = hours
        ? hours + " h " + Math.round(runMinutes % 60) + " min"
        : Math.round(runMinutes) + " min";

    // Overall status.
    const state = !connected ? "error" : (stale ? "warn" : "ok");
    const text = { ok: "LIVE", warn: "RADAR DELAYED", error: s.lastError ? "RETRYING" : "CONNECTING" }[state];
    $("systemStatusText").textContent = text;
    $("systemStatus").dataset.state = state;
    $("diagDot").dataset.state = state;
    $("diagMessage").textContent =
        state === "ok" ? "Radar loop running" :
        state === "warn" ? "Newest radar is " + newestAge + " min old" :
        (s.lastError || "Waiting for radar");
}

// Keep "minutes ago" and uptime current between radar updates.
setInterval(render, 10000);

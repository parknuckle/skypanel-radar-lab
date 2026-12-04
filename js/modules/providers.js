/* ========================================
   SKYPANEL RADAR LAB
   RADAR PROVIDERS

   Every provider answers the same two questions:
     listTimes()  -> available radar times (ISO strings, oldest first)
     tileUrl(t)   -> map tile address for one radar time

   To add or replace a radar source, add a provider here.
   Nothing else in the radar code needs to change.
======================================== */

// ----------------------------------------
// NOAA / NWS — MRMS quality-controlled base reflectivity.
// The same radar radar.weather.gov shows. Ground clutter and
// non-precipitation echoes are removed. US only.
// Public domain US government data (credit NOAA, don't imply
// endorsement).
// ----------------------------------------

const NOAA_WMS =
    "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows";

const noaa = {

    id: "noaa",
    name: "NOAA / NWS",
    attribution: "Radar: NOAA / National Weather Service",

    async listTimes() {

        const response = await fetch(
            NOAA_WMS + "?service=WMS&request=GetCapabilities&version=1.3.0"
        );

        if (!response.ok) {
            throw new Error("NOAA time list: HTTP " + response.status);
        }

        const xml = await response.text();
        const match = xml.match(/<Dimension[^>]*name="time"[^>]*>([^<]*)</i);

        if (!match) {
            throw new Error("NOAA time list: no times found");
        }

        return match[1].trim().split(",").map(t => t.trim()).filter(Boolean);
    },

    tileUrl(time) {
        return NOAA_WMS +
            "?service=WMS&request=GetMap&version=1.3.0" +
            "&layers=conus_bref_qcd&styles=" +
            "&format=image/png&transparent=true" +
            "&crs=EPSG:3857&width=256&height=256" +
            "&bbox={bbox-epsg-3857}" +
            "&time=" + encodeURIComponent(time);
    }
};

// ----------------------------------------
// Iowa Environmental Mesonet — NEXRAD N0Q composite.
// Kept for comparison only: it includes unfiltered clutter,
// which shows up as hard-edged rectangles.
// ----------------------------------------

const iem = {

    id: "iem",
    name: "IEM (comparison)",
    attribution: "Radar: Iowa Environmental Mesonet",

    async listTimes() {

        const iso = d => d.toISOString().slice(0, 16) + "Z";
        const end = new Date();
        const start = new Date(end.getTime() - 120 * 60000);

        const response = await fetch(
            "https://mesonet.agron.iastate.edu/json/radar.py?operation=list" +
            "&radar=USCOMP&product=N0Q&start=" + iso(start) + "&end=" + iso(end)
        );

        if (!response.ok) {
            throw new Error("IEM time list: HTTP " + response.status);
        }

        const data = await response.json();
        return (data.scans || []).map(s => s.ts);
    },

    tileUrl(time) {
        const stamp = time.replace(/[-:TZ]/g, "").slice(0, 12);
        return "https://mesonet.agron.iastate.edu/c/tile.py/1.0.0/" +
            "ridge::USCOMP-N0Q-" + stamp + "/{z}/{x}/{y}.png";
    }
};

export const providers = { noaa, iem };
export const defaultProviderId = "noaa";

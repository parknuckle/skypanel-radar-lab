
/* ========================================
   SKYPANEL RADAR LAB
   LOCATION SEARCH MODULE
======================================== */

const searchInput = document.getElementById("locationSearch");
const searchButton = document.getElementById("searchLocation");
const locationStatus = document.getElementById("locationStatus");
const diagnosticLog = document.getElementById("diagnosticLog");
const locationResults = document.getElementById("locationResults");

let searchMatches = [];

window.radarLocation = {
    name: "Corning, New York",
    latitude: null,
    longitude: null
};

// Select a location
function selectLocation(place) {

    const locationName = [
        place.name,
        place.admin1,
        place.country
    ].filter(Boolean).join(", ");

    window.radarLocation = {
        name: locationName,
        latitude: Number(place.latitude),
        longitude: Number(place.longitude)
    };

    
    window.dispatchEvent(new Event("radarLocationChanged"));


    searchInput.value = locationName;
    locationStatus.textContent = locationName;
    locationResults.hidden = true;

    diagnosticLog.textContent =
        "Location selected successfully.\n" +
        "Latitude: " + place.latitude + "\n" +
        "Longitude: " + place.longitude;

    console.log("Selected radar location:", window.radarLocation);
}

// Display matching locations
function showLocationResults(places) {

    locationResults.replaceChildren();
    searchMatches = places;

    places.forEach((place, index) => {

        const button = document.createElement("button");
        button.type = "button";
        button.className = "location-result";

        const title = document.createElement("strong");
        title.textContent = place.name;

        const details = document.createElement("span");
        details.textContent = [
            place.admin1,
            place.country
        ].filter(Boolean).join(", ");

        button.append(title, details);

        button.addEventListener("click", () => {
            selectLocation(searchMatches[index]);
        });

        locationResults.appendChild(button);
    });

    locationResults.hidden = places.length === 0;
}

// Search for a location
async function searchLocation() {

    const query = searchInput.value.trim();

    if (!query) {
        locationStatus.textContent = "Enter a location";
        return;
    }

    searchButton.disabled = true;
    searchButton.textContent = "SEARCHING...";
    locationResults.hidden = true;
    locationStatus.textContent = "Searching...";

    diagnosticLog.textContent = "Searching for: " + query;

    try {

        const isZipCode = /^\d{5}$/.test(query);

        if (isZipCode) {

            const response = await fetch(
                `https://api.zippopotam.us/us/${query}`
            );

            if (!response.ok) {
                throw new Error("ZIP code not found.");
            }

            const data = await response.json();

            if (!data.places || data.places.length === 0) {
                throw new Error("ZIP code not found.");
            }

            const place = {
                name: data.places[0]["place name"],
                admin1: data.places[0].state,
                country: "United States",
                latitude: Number(data.places[0].latitude),
                longitude: Number(data.places[0].longitude)
            };

            selectLocation(place);

        } else {

            const url =
                "https://geocoding-api.open-meteo.com/v1/search?" +
                new URLSearchParams({
                    name: query,
                    count: 10,
                    language: "en",
                    format: "json"
                });

            const response = await fetch(url);

            if (!response.ok) {
                throw new Error("Location service returned HTTP " + response.status);
            }

            const data = await response.json();

            if (!data.results || data.results.length === 0) {
                throw new Error("No matching locations found.");
            }

            const places = data.results.map(place => ({
                name: place.name,
                admin1: place.admin1 || "",
                country: place.country || "",
                latitude: place.latitude,
                longitude: place.longitude
            }));

            showLocationResults(places);

            locationStatus.textContent =
                places.length + " matching locations";

            diagnosticLog.textContent =
                places.length + " locations found.\n" +
                "Choose the correct location from the dropdown.";

        }

    } catch (error) {

        locationResults.hidden = true;
        locationStatus.textContent = "Search failed";
        diagnosticLog.textContent = "LOCATION ERROR: " + error.message;

        console.error("Location search error:", error);

    } finally {

        searchButton.disabled = false;
        searchButton.textContent = "SEARCH LOCATION";

    }
}

// Search button
searchButton.addEventListener("click", searchLocation);

// Enter key
searchInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        searchLocation();
    }
});


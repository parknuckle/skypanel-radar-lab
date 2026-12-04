/*
* Keep Silk Open
* https://gitlab.com/DaGammla/keep-silk-open
*
* Released under the MIT license
* https://gitlab.com/DaGammla/keep-silk-open/-/blob/main/LICENSE
*
* 2022 by DaGammla
*
* ----------------------------------------------------------
* Modified for SkyPanel (2026) to recover by itself:
*  - media.mp3 is downloaded once and replayed from memory,
*    so a Wi-Fi blip can't break the loop.
*  - Playback restarts after a pause (for example when Alexa
*    talks, or a timer or alarm goes off), an error or a stall,
*    not only when the clip ends.
*  - A watchdog checks every 30 seconds and restarts playback
*    if it has stopped for any reason.
* The original idea and approach are DaGammla's.
* ----------------------------------------------------------
*/

(() => {
    const userAgent = navigator.userAgent.toLowerCase()
    const alwaysUse = typeof AlwaysUseSilk != "undefined" && !!AlwaysUseSilk

    if (!(userAgent.includes("silk") || alwaysUse)) return

    const visualMode = typeof SilkVisualMode != "undefined" && !!SilkVisualMode

    // Find media.mp3 next to this script (works with ?v= on the link).
    const script =
        document.currentScript ||
        document.querySelector('script[src*="keep.js"]')

    let networkSource = script ? script.getAttribute("src") : "js/keep.js"
    networkSource = networkSource.slice(0, networkSource.lastIndexOf("/") + 1) + "media.mp3"

    // Until the in-memory copy is ready, use the network file.
    let source = networkSource + `?q=${Date.now()}`

    const audio = document.createElement("audio")
    audio.controls = visualMode
    audio.muted = true
    audio.autoplay = true
    audio.src = source
    document.body.appendChild(audio)

    // Download the clip once and keep it in memory.
    fetch(networkSource)
        .then(response => {
            if (!response.ok) throw new Error("media.mp3: " + response.status)
            return response.blob()
        })
        .then(blob => {
            source = URL.createObjectURL(blob)
        })
        .catch(err => {
            // Keep using the network file; the loop still works.
            console.log("Keep-alive: using network audio.", err)
        })

    let lastRestart = 0

    // Start the clip again from the beginning.
    const reload = () => {

        // Don't restart more than once every 2 seconds.
        const now = Date.now()
        if (now - lastRestart < 2000) return
        lastRestart = now

        audio.src = source
        try { audio.currentTime = 0 } catch (e) {}

        const playing = audio.play()

        if (playing && playing.catch) {
            playing.catch(err => {
                // Blocked or interrupted. The watchdog tries again.
                console.log("Keep-alive: play failed.", err && err.name)
            })
        }

    }

    // Clip finished: loop it (original behavior).
    audio.onended = reload

    // Paused by something else (Alexa, a timer, an alarm):
    // give it a moment, then start again if it's still stopped.
    audio.addEventListener("pause", () => {
        setTimeout(() => {
            if (audio.paused && !audio.ended) reload()
        }, 3000)
    })

    // Playback broke: try again shortly.
    audio.addEventListener("error", () => {
        setTimeout(() => {
            if (audio.paused || audio.error) reload()
        }, 5000)
    })

    // Watchdog: every 30 seconds, make sure it's still playing
    // and actually moving (not stuck).
    let lastPosition = -1

    setInterval(() => {

        const stuck =
            !audio.paused && audio.currentTime === lastPosition

        if (audio.paused || audio.ended || stuck) reload()

        lastPosition = audio.currentTime

    }, 30000)

    // First touch: browsers allow full playback only after a
    // tap or key press, so restart unmuted (original behavior).
    const listenEvents = ["keydown", "pointerdown", "click"]

    const startMedia = () => {
        lastRestart = 0
        reload()
        audio.muted = false
    }

    listenEvents.forEach(ev => document.addEventListener(ev, startMedia))

    // Once it's playing after a tap, stop listening for taps.
    audio.onplaying = () => {
        if (!audio.muted) {
            listenEvents.forEach(ev => document.removeEventListener(ev, startMedia))
        }
    }
})()

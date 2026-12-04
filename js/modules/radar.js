/* ========================================
   SKYPANEL RADAR LAB
   RADAR LOOP ENGINE

   How it stays fast and light (the lessons from September):

   1. Each radar time is its own map layer. Its images are
      downloaded ONCE. The animation only shows one layer and
      hides the rest, so looping costs no downloads.

   2. Times are picked on a fixed clock grid (every 10 minutes:
      10:00, 10:10, 10:20 ...) plus the newest. On each refresh
      most times are unchanged and are reused, so only genuinely
      new radar is requested from the provider.

   3. The time list is refreshed every few minutes. New times
      are added, old ones removed, so the loop never goes stale
      even if the page runs for days.

   4. A time whose images didn't all arrive is rebuilt on the
      next refresh (images already received come from the
      browser cache). Times that aren't ready are skipped by
      the animation instead of flashing blank.

   5. No refreshing while the page is hidden.
======================================== */

const MINUTE = 60 * 1000;

export class RadarLoop {

    constructor(map, options) {

        const o = options || {};

        this.map = map;
        this.provider = o.provider;

        this.frameCount = o.frameCount || 7;          // radar times in the loop
        this.slotMinutes = o.slotMinutes || 10;       // spacing between times
        this.stepMs = o.stepMs || 800;                // time per frame
        this.holdLastMs = o.holdLastMs || 2000;       // pause on the newest frame
        this.refreshMinutes = o.refreshMinutes || 5;  // how often to check for new radar
        this.opacity = o.opacity || 0.8;
        this.beforeLayerId = o.beforeLayerId;         // draw radar under map labels

        this.onUpdate = o.onUpdate || function () {};
        this.log = o.log || function () {};

        this.frames = [];          // { time, id, addedAt, ready }
        this.current = -1;         // index into this.frames being shown
        this.playing = false;

        this.stats = {
            refreshes: 0,
            failedRefreshes: 0,
            framesAdded: 0,
            framesRemoved: 0,
            framesRebuilt: 0,
            tileErrors: 0,
            lastRefresh: null,
            lastError: null
        };

        this._animTimer = null;
        this._destroyed = false;
        this._refreshing = false;
        this._nextRefreshAt = 0;

        // Refresh timing doesn't rely on one long timer (browsers can
        // delay or drop those for background pages). Instead the next
        // refresh time is remembered, and both the animation and this
        // 30-second check compare it with the real clock.
        this._watchdog = setInterval(() => this._checkRefresh(), 30 * 1000);

        // Count tile failures for diagnostics.
        this._onMapError = (event) => {
            if (event && event.sourceId && event.sourceId.indexOf("radar-") === 0) {
                this.stats.tileErrors++;
            }
        };
        map.on("error", this._onMapError);

        // Note when a radar time has all of its images.
        this._onSourceData = () => this._updateReady();
        map.on("sourcedata", this._onSourceData);

        // Don't refresh while the page is hidden; catch up when shown.
        this._onVisibility = () => this._checkRefresh();
        document.addEventListener("visibilitychange", this._onVisibility);
    }

    // ------------------------------------
    // Public controls
    // ------------------------------------

    async start() {
        await this.refresh();
        this.play();
    }

    play() {
        if (this.playing) return;
        this.playing = true;
        this._scheduleStep(0);
        this._emit();
    }

    pause() {
        this.playing = false;
        clearTimeout(this._animTimer);
        this._emit();
    }

    setSpeed(stepMs) {
        this.stepMs = stepMs;
    }

    // Show one frame by index (used by the timeline slider).
    showFrame(index) {
        if (index < 0 || index >= this.frames.length) return;
        this._show(index);
    }

    // Switch radar source: drop everything and start over.
    async setProvider(provider) {
        this.log("Switching provider to " + provider.name);
        this.provider = provider;
        this._removeFrames(this.frames.slice());
        this.frames = [];
        this.current = -1;
        // Due now. If a refresh for the old provider is still running,
        // it stops itself and the next check (within a second) runs this.
        this._nextRefreshAt = 0;
        await this.refresh();
    }

    destroy() {
        this._destroyed = true;
        this.pause();
        clearInterval(this._watchdog);
        this.map.off("error", this._onMapError);
        this.map.off("sourcedata", this._onSourceData);
        document.removeEventListener("visibilitychange", this._onVisibility);
        this._removeFrames(this.frames.slice());
        this.frames = [];
    }

    // ------------------------------------
    // Refresh: fetch the time list, add new times, drop old ones
    // ------------------------------------

    // Called often (every animation step and every 30 s): refresh
    // when the scheduled time has passed and the page is showing.
    _checkRefresh() {
        if (this._destroyed || this._refreshing || document.hidden) return;
        if (Date.now() >= this._nextRefreshAt) this.refresh();
    }

    async refresh() {

        if (this._destroyed || this._refreshing) return;
        this._refreshing = true;

        try {
            await this._doRefresh();
        }
        finally {
            this._refreshing = false;
        }
    }

    async _doRefresh() {

        // When the next refresh is due (moved sooner on failure).
        const scheduleNext = (minutes) => {
            this._nextRefreshAt = Date.now() + minutes * MINUTE;
        };

        let allTimes;
        const provider = this.provider;

        try {
            allTimes = await provider.listTimes();
        }
        catch (error) {
            this.stats.failedRefreshes++;
            this.stats.lastError = error.message;
            this.log("Refresh failed: " + error.message + " (keeping current radar, retrying in 1 min)");
            scheduleNext(1);
            this._emit();
            return;
        }

        // Provider was switched while waiting; that switch refreshes itself.
        if (provider !== this.provider) return;

        const wanted = this._pickTimes(allTimes);
        const wantedSet = new Set(wanted);
        const haveSet = new Set(this.frames.map(f => f.time));

        // Remove times that fell out of the loop.
        const toRemove = this.frames.filter(f => !wantedSet.has(f.time));
        this._removeFrames(toRemove);

        // Rebuild times whose images never all arrived.
        const now = Date.now();
        const stuck = this.frames.filter(f =>
            wantedSet.has(f.time) && !f.ready && now - f.addedAt > MINUTE
        );
        stuck.forEach(f => {
            this._removeFrames([f]);
            haveSet.delete(f.time);
            this.stats.framesRebuilt++;
        });

        // Keep the ones we still want, add the new ones.
        const kept = this.frames.filter(f =>
            wantedSet.has(f.time) && stuck.indexOf(f) === -1
        );

        const added = [];
        wanted.forEach(time => {
            if (!haveSet.has(time)) added.push(this._addFrame(time));
        });

        // Remember which time was showing so the loop doesn't jump.
        const showingTime = this.current >= 0 && this.frames[this.current]
            ? this.frames[this.current].time
            : null;

        this.frames = kept.concat(added).sort((a, b) =>
            Date.parse(a.time) - Date.parse(b.time)
        );

        this.current = showingTime
            ? this.frames.findIndex(f => f.time === showingTime)
            : -1;

        this.stats.refreshes++;
        this.stats.lastRefresh = Date.now();
        this.stats.lastError = null;

        this.log(
            "Refresh: " + this.frames.length + " times, " +
            added.length + " new, " + toRemove.length + " removed" +
            (stuck.length ? ", " + stuck.length + " rebuilt" : "") +
            ". Newest " + this._ageText(this.newestTime()) + "."
        );

        // Show the newest frame right away on the first load.
        if (this.current === -1 && this.frames.length) {
            this._show(this.frames.length - 1);
        }

        scheduleNext(this.refreshMinutes);
        this._emit();
    }

    // ------------------------------------
    // Choosing which times to show
    // ------------------------------------

    _pickTimes(allTimes) {

        const times = allTimes
            .map(t => ({ t: t, ms: Date.parse(t) }))
            .filter(x => !isNaN(x.ms))
            .sort((a, b) => a.ms - b.ms);

        if (!times.length) return [];

        const newest = times[times.length - 1];
        const slot = this.slotMinutes * MINUTE;
        const gridEnd = Math.floor(newest.ms / slot) * slot;

        const chosen = [];

        // One time per clock slot: the latest time at or before the
        // slot mark (within one slot). Same answer on every refresh.
        for (let k = 0; k < this.frameCount - 1; k++) {
            const target = gridEnd - k * slot;
            let pick = null;
            for (let i = times.length - 1; i >= 0; i--) {
                if (times[i].ms <= target && times[i].ms > target - slot) {
                    pick = times[i];
                    break;
                }
            }
            if (pick && chosen.indexOf(pick) === -1) chosen.push(pick);
        }

        // Always end on the newest radar.
        if (chosen.indexOf(newest) === -1) chosen.push(newest);

        return chosen
            .sort((a, b) => a.ms - b.ms)
            .slice(-this.frameCount)
            .map(x => x.t);
    }

    // ------------------------------------
    // Map layers
    // ------------------------------------

    _layerId(time) {
        return "radar-" + this.provider.id + "-" + time.replace(/[^0-9]/g, "");
    }

    _addFrame(time) {

        const id = this._layerId(time);

        this.map.addSource(id, {
            type: "raster",
            tiles: [this.provider.tileUrl(time)],
            tileSize: 256
        });

        this.map.addLayer({
            id: id,
            type: "raster",
            source: id,
            paint: {
                "raster-opacity": 0,
                "raster-opacity-transition": { duration: 0, delay: 0 },
                "raster-fade-duration": 0
            }
        }, this.beforeLayerId);

        this.stats.framesAdded++;

        return { time: time, id: id, addedAt: Date.now(), ready: false };
    }

    _removeFrames(list) {
        list.forEach(f => {
            if (this.map.getLayer(f.id)) this.map.removeLayer(f.id);
            if (this.map.getSource(f.id)) this.map.removeSource(f.id);
            this.stats.framesRemoved++;
        });
    }

    _updateReady() {
        let changed = false;
        this.frames.forEach(f => {
            const ready = !!this.map.getSource(f.id) && this.map.isSourceLoaded(f.id);
            if (ready !== f.ready) {
                f.ready = ready;
                changed = true;
            }
        });
        if (changed) this._emit();
    }

    // ------------------------------------
    // Animation
    // ------------------------------------

    _show(index) {

        const previous = this.frames[this.current];
        const next = this.frames[index];
        if (!next) return;

        if (previous && previous !== next && this.map.getLayer(previous.id)) {
            this.map.setPaintProperty(previous.id, "raster-opacity", 0);
        }

        this.map.setPaintProperty(next.id, "raster-opacity", this.opacity);
        this.current = index;
        this._emit();
    }

    _scheduleStep(delay) {
        clearTimeout(this._animTimer);
        this._animTimer = setTimeout(() => this._step(), delay);
    }

    _step() {

        if (!this.playing || this._destroyed) return;

        const count = this.frames.length;

        if (count) {

            // Next frame that has all its images (skip unready ones).
            let next = this.current;
            for (let i = 0; i < count; i++) {
                next = (next + 1) % count;
                if (this.frames[next].ready) break;
            }

            if (this.frames[next] && this.frames[next].ready) {
                this._show(next);
            }
        }

        const isLast = this.current === this.frames.length - 1;
        this._scheduleStep(isLast ? this.holdLastMs : this.stepMs);

        // The animation doubles as the refresh clock.
        this._checkRefresh();
    }

    // ------------------------------------
    // Info for the page
    // ------------------------------------

    newestTime() {
        return this.frames.length ? this.frames[this.frames.length - 1].time : null;
    }

    currentTime() {
        const f = this.frames[this.current];
        return f ? f.time : null;
    }

    readyCount() {
        return this.frames.filter(f => f.ready).length;
    }

    _ageText(time) {
        if (!time) return "n/a";
        const min = Math.round((Date.now() - Date.parse(time)) / MINUTE);
        return min + " min old";
    }

    _emit() {
        try {
            this.onUpdate(this);
        } catch (error) {
            console.error("Radar update handler failed:", error);
        }
    }
}

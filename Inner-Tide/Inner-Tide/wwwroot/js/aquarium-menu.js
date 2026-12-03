const taskMenuLink = document.querySelector(".task-tab a");
let fishList = [];
let aquariumTiltBaseline = null;
let latestAquariumTiltReading = null;
let aquariumTiltX = 0;
let aquariumCameraZoomActive = false;
let aquariumFoodPellets = [];
let heldFeedingPelletType = null;
let dropFeedingPellet = null;
let aquariumAnimationRunning = false;
let aquariumFishReady = Promise.resolve();
let aquariumObjectsReady = Promise.resolve();
let closeActiveAquariumMenu = null;
let inventoryFishCache = null;
let inventoryItemsCache = null;
let selectedObjectDrag = null;
let objectPlacementInProgress = false;
let pendingObjectPlacementSaves = 0;
let refreshObjectsAfterPlacementSave = false;
let objectPlacementNoticeTimeout;
const storeBtn = document.querySelector("#storeBtn");
const storePanel = document.querySelector("#tankStorePanel");
const storeBackdrop = document.querySelector("#tankStoreBackdrop");
const editorBtn = document.querySelector("#editorBtn");
const editorToolbar = document.querySelector("#editorToolbar");
const editorCloseButton = document.querySelector("#editorCloseButton");
const editorMoreItems = document.querySelector("#editorMoreItems");
const editorForegroundLabel = document.querySelector("#editorForegroundLabel");
const editorForegroundNumber = document.querySelector("#editorForegroundNumber");
const editorInventoryPanel = document.querySelector("#editorInventoryPanel");
const editorInventoryBackdrop = document.querySelector("#editorInventoryBackdrop");

window.setAquariumTilt = function (x, _y, orientation) {
    if (!document.body.classList.contains("aquarium-page") ||
        document.body.classList.contains("editor-mode")) {
        aquariumTiltBaseline = null;
        latestAquariumTiltReading = null;
        aquariumTiltX = 0;
        document.querySelector("#aquarium")?.style.setProperty("--aquarium-roll-angle", "0deg");
        return;
    }

    if (!Number.isFinite(x) || !Number.isFinite(orientation)) return;
    latestAquariumTiltReading = { x, orientation };
    if (aquariumCameraZoomActive) {
        aquariumTiltBaseline = { x, orientation };
        aquariumTiltX = 0;
        document.querySelector("#aquarium")?.style.setProperty("--aquarium-roll-angle", "0deg");
        return;
    }

    if (aquariumTiltBaseline === null || aquariumTiltBaseline.orientation !== orientation) {
        aquariumTiltBaseline = { x, orientation };
        aquariumTiltX = 0;
        document.querySelector("#aquarium")?.style.setProperty("--aquarium-roll-angle", "0deg");
        return;
    }

    const normalizeTilt = (value, deadZone) => {
        const magnitude = Math.abs(value);
        if (magnitude <= deadZone) return 0;
        return Math.sign(value) * Math.min(1, (magnitude - deadZone) / (1 - deadZone));
    };

    const horizontalTiltDirection = window.innerWidth < 800 ? -1 : 1;
    aquariumTiltX = normalizeTilt(x - aquariumTiltBaseline.x, 0.3) * horizontalTiltDirection;
    document.querySelector("#aquarium")?.style.setProperty(
        "--aquarium-roll-angle",
        `${(aquariumTiltX * 6).toFixed(2)}deg`
    );
};

const aquariumObjectGridColumns = 28;
const aquariumObjectGridRows = 4;
const aquariumObjectGridVisualRows = 16;
const aquariumObjectGridSandRowOffset = aquariumObjectGridVisualRows - aquariumObjectGridRows;

function getAquariumObjectGridMetrics() {
    const aquarium = document.querySelector("#aquarium");
    if (!aquarium) return null;

    const width = aquarium.clientWidth;
    const height = aquarium.clientHeight;
    if (width <= 0 || height <= 0) return null;

    const visualRows = Math.max(
        aquariumObjectGridRows,
        Math.round(height / (width / aquariumObjectGridColumns))
    );
    const cellSize = Math.min(width / aquariumObjectGridColumns, height / visualRows);
    const gridWidth = cellSize * aquariumObjectGridColumns;
    const gridHeight = cellSize * visualRows;
    const rowScale = visualRows / aquariumObjectGridVisualRows;
    const viewportScale = Math.min(1, width / 1920, height / 1080);

    return {
        width,
        height,
        cellSize,
        visualRows,
        rowScale,
        artCellSize: cellSize * rowScale * (0.94 + 0.06 * viewportScale),
        gridWidth,
        gridHeight,
        offsetX: (width - gridWidth) / 2,
        offsetY: (height - gridHeight) / 2
    };
}

function positionAquariumObject(object, grid, metrics) {
    const dimensions = parseItemGridSpace(object.dataset.gridSpace);
    if (!dimensions) return;

    const gridX = Number(object.dataset.gridX);
    const gridY = Number(object.dataset.gridY);
    const rowOffset = grid.dataset.gridRegion === "water" ? 0 : aquariumObjectGridSandRowOffset;
    object.style.left = `${metrics.offsetX + gridX * metrics.cellSize}px`;
    object.style.top = `${metrics.offsetY + (rowOffset + gridY) * metrics.rowScale * metrics.cellSize}px`;
    object.style.width = `${dimensions.width * metrics.cellSize}px`;
    object.style.height = `${dimensions.height * metrics.rowScale * metrics.cellSize}px`;
    const artCellSize = metrics.artCellSize;
    object.style.setProperty("--object-grid-image-width", `${dimensions.width * artCellSize}px`);
    object.style.setProperty("--object-grid-image-height", `${dimensions.height * artCellSize}px`);
    object.style.setProperty("--object-grid-cell-width", `${metrics.cellSize}px`);
    object.style.setProperty("--object-grid-cell-height", `${metrics.cellSize}px`);
}

function updateAquariumObjectGridSizing() {
    const aquarium = document.querySelector("#aquarium");
    const metrics = getAquariumObjectGridMetrics();
    if (!aquarium || !metrics) return;

    aquarium.style.setProperty("--aquarium-object-grid-cell-size", `${metrics.cellSize}px`);
    aquarium.style.setProperty("--aquarium-object-grid-visual-rows", String(metrics.visualRows));
    aquarium.style.setProperty("--aquarium-object-grid-width", `${metrics.gridWidth}px`);
    aquarium.style.setProperty("--aquarium-object-grid-height", `${metrics.gridHeight}px`);
    aquarium.style.setProperty("--aquarium-object-grid-offset-x", `${metrics.offsetX}px`);
    aquarium.style.setProperty("--aquarium-object-grid-offset-y", `${metrics.offsetY}px`);

    document.querySelectorAll(".sand-object-grid").forEach(grid => {
        grid.querySelectorAll(".aquarium-object").forEach(object => {
            positionAquariumObject(object, grid, metrics);
        });
    });

    if (selectedObjectDrag) {
        const drag = selectedObjectDrag;
        drag.preview.style.width = `${metrics.cellSize * drag.dimensions.width}px`;
        drag.preview.style.height = `${metrics.cellSize * metrics.rowScale * drag.dimensions.height}px`;
        const artCellSize = metrics.artCellSize;
        drag.preview.style.setProperty("--object-grid-image-width", `${artCellSize * drag.dimensions.width}px`);
        drag.preview.style.setProperty("--object-grid-image-height", `${artCellSize * drag.dimensions.height}px`);
        drag.preview.style.setProperty("--object-grid-cell-width", `${metrics.cellSize}px`);
        drag.preview.style.setProperty("--object-grid-cell-height", `${metrics.cellSize}px`);
        if (drag.lastPointer) updateObjectDragPreview(drag.lastPointer);
    }
}

window.addEventListener("resize", updateAquariumObjectGridSizing);
updateAquariumObjectGridSizing();

const aquariumFiveHelmetDefaults = { x: 5, y: 20, scale: 1.5 };
// Override by exact species name; x and y are percentages.
const aquariumFiveHelmetSettingsBySpecies = {
    "Clownfish": { x: 5, y: 20, scale: 1.5 },
    "Australian Prowfish": { x: 0, y: 20, scale: 1.2 },
    "Jewelfish": { x: 5, y: 20, scale: 1.5 },
    "Beardfish": { x: 5, y: 20, scale: 1.5 },
    "Boxfish": { x: 5, y: 20, scale: 1.5 },
    "Brook Trout": { x: 0, y: 30, scale: 1.3 },
    "Northern Searobin": { x: 0, y: 25, scale: 1.5 },
    "Starry Flounder": { x: 5, y: 20, scale: 1.5 },
    "Pink Salmon": { x: 5, y: 20, scale: 1.5 },
    "Pelican Eel": { x: 0, y: 20, scale: 1.5 },
    "Paddlefish": { x: 20, y: 30, scale: 0.9 },
    "Butterfly Ray": { x: 0, y: 40, scale: 1.2 },
    "Yellowtail Amberjack": { x: 5, y: 20, scale: 1.5 },
    "Gombessa": { x: 5, y: 20, scale: 1.5 }
};
let pelletInventory = { small: 0, large: 0 };
const aquariumMusicTrackOptions = [
    { id: "aquarium-1", name: "Aquarium 1", file: "Aquarium_1.mp3" },
    { id: "aquarium-2", name: "Aquarium 2", file: "Aquarium_2.mp3" },
    { id: "aquarium-3", name: "Aquarium 3", file: "Aquarium_3.mp3" },
    { id: "aquarium-4", name: "Aquarium 4", file: "Aquarium_4.mp3" },
    { id: "aquarium-5", name: "Aquarium 5", file: "Aquarium_5.mp3" },
    { id: "aquatic", name: "Aquatic", file: "Aquatic.mp3" }
];
let currentAquariumMusicTrackId = null;
let selectAquariumMusicTrack = null;
let activateAquariumRecordPlayer = null;
let resumeAquariumMusicAfterRecordPlayer = null;
let showAquariumCompletionPopup = null;
let aquariumCompletionPending = false;

function showPendingAquariumCompletionPopup() {
    const editorToolbar = document.querySelector("#editorToolbar");
    if (
        !aquariumCompletionPending ||
        document.body.classList.contains("editor-mode") ||
        (editorToolbar && !editorToolbar.hidden)
    ) {
        return;
    }

    aquariumCompletionPending = false;
    if (!showAquariumCompletionPopup) {
        console.error("Aquarium completion popup is unavailable.");
        return;
    }

    try {
        showAquariumCompletionPopup();
    } catch (error) {
        console.error("Could not show the aquarium completion popup.", error);
    }
}

function getAquariumMusicTrack(trackId) {
    return aquariumMusicTrackOptions.find(track => track.id === trackId) ?? null;
}

function updateAquariumMusicTrackList() {
    document.querySelectorAll(".aquarium-music-track").forEach(button => {
        button.classList.toggle("is-playing", button.dataset.trackId === currentAquariumMusicTrackId);
    });

    const nowPlaying = document.querySelector("#aquariumMusicNowPlaying");
    const currentTrack = getAquariumMusicTrack(currentAquariumMusicTrackId);
    if (nowPlaying && currentTrack) {
        nowPlaying.textContent = `Now playing: ${currentTrack.name}`;
    }
}

function renderAquariumMusicTrackList() {
    const trackList = document.querySelector("#aquariumMusicTrackList");
    if (!trackList) {
        throw new Error("Cannot open the aquarium music menu because its track list is missing.");
    }

    trackList.replaceChildren();
    aquariumMusicTrackOptions.forEach(track => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "aquarium-music-track";
        button.dataset.trackId = track.id;
        button.textContent = track.name;
        button.addEventListener("click", () => {
            if (!selectAquariumMusicTrack) {
                throw new Error("Aquarium music selection is not available.");
            }
            selectAquariumMusicTrack(track.id);
        });
        trackList.appendChild(button);
    });
    updateAquariumMusicTrackList();
}

function isLittleScubaDiver(name) {
    return typeof name === "string" && name.trim().toLowerCase() === "little scuba diver man";
}

function isAquariumRecordPlayer(name, sprite) {
    const itemDescription = `${name ?? ""} ${sprite ?? ""}`;
    return /\b(?:record[\s_-]*player|turntable|gramophone|phonograph|jukebox|vinyl|radio|stereo|music[\s_-]*(?:player|box))\b/i
        .test(itemDescription);
}

function isSandCastle(name) {
    return typeof name === "string" && /sand[\s-]*castle/i.test(name);
}

function parseItemGridSpace(gridSpace) {
    const dimensions = typeof gridSpace === "string" ? gridSpace.toLowerCase().split("x") : [];
    if (dimensions.length !== 2) return null;

    const width = Number(dimensions[0]);
    const height = Number(dimensions[1]);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return null;
    return { width, height };
}

function showObjectPlacementNotice(message) {
    const notice = document.querySelector("#editorPlacementNotice");
    if (!notice) return;

    notice.textContent = message;
    notice.hidden = false;
    window.clearTimeout(objectPlacementNoticeTimeout);
    objectPlacementNoticeTimeout = window.setTimeout(() => {
        notice.hidden = true;
    }, 3500);
}

function getRecentFishStorageKey(layer = document.body.dataset.editorLayerStorageKey || "Water Level") {
    const accountId = document.body.dataset.accountId || "anonymous";
    const aquariumId = document.body.dataset.aquariumId || "1";
    return `innerTide.aquariumRecentFish.${accountId}.${aquariumId}.${layer}`;
}

function getRecentObjectStorageKey() {
    const accountId = document.body.dataset.accountId || "anonymous";
    const aquariumId = document.body.dataset.aquariumId || "1";
    return `innerTide.aquariumRecentObjects.${accountId}.${aquariumId}`;
}

function clearEditorItemSlots() {
    document.querySelectorAll(".editor-item-slot").forEach(slot => {
        slot.replaceChildren();
        slot.classList.remove("inventoryGrabbable", "inventoryObjectGrabbable", "is-depleted", "is-object-slot");
        slot.removeAttribute("value");
        slot.removeAttribute("value2");
        delete slot.dataset.userItemId;
        delete slot.dataset.itemId;
        delete slot.dataset.sprite;
        delete slot.dataset.gridSpace;
        delete slot.dataset.isFloating;
        delete slot.dataset.name;
        delete slot.dataset.species;
        delete slot.dataset.description;
        delete slot.dataset.acquiredAt;
        delete slot.dataset.funFacts;
        delete slot.dataset.height;
        delete slot.dataset.width;
        slot.disabled = true;
        slot.title = "";
    });
}

const editorLayerList = document.querySelector(".editor-layer-list");
const editorItemSlotTemplate = editorLayerList?.querySelector(".editor-item-slot")?.cloneNode(false);
const editorItemSlotMediaQuery = window.matchMedia("(max-height: 739.99px)");

function updateEditorItemSlotCount() {
    if (!editorLayerList || !(editorItemSlotTemplate instanceof HTMLButtonElement)) return;

    const desiredSlotCount = editorItemSlotMediaQuery.matches ? 6 : 8;
    const slots = [...editorLayerList.querySelectorAll(".editor-item-slot")];
    while (slots.length > desiredSlotCount) {
        slots.pop().remove();
    }

    const moreButton = editorLayerList.querySelector(".editor-layer-more");
    while (slots.length < desiredSlotCount) {
        const slot = editorItemSlotTemplate.cloneNode(false);
        editorLayerList.insertBefore(slot, moreButton);
        slots.push(slot);
    }
}

updateEditorItemSlotCount();
editorItemSlotMediaQuery.addEventListener("change", () => {
    updateEditorItemSlotCount();
    renderEditorRecentShortcuts();
});

function renderRecentFishShortcut(inventoryFish) {
    if (!Array.isArray(inventoryFish)) return;

    const slots = [...document.querySelectorAll(".editor-item-slot")];
    if (slots.length === 0 || slots.some(slot => !(slot instanceof HTMLButtonElement))) return;

    let recentFishList = [];
    try {
        const storedFish = localStorage.getItem(getRecentFishStorageKey());
        const parsedFish = storedFish ? JSON.parse(storedFish) : [];
        recentFishList = Array.isArray(parsedFish) ? parsedFish : parsedFish ? [parsedFish] : [];
    } catch (error) {
        console.error("Could not load the recent aquarium fish.", error);
    }

    const claimedFishIds = new Set();
    slots.forEach((slot, index) => {
        const recentFish = recentFishList[index];
        if (!recentFish?.fishId || !recentFish?.sprite || !recentFish?.species) {
            return;
        }

        const fish = inventoryFish.find(item =>
            item.fishId === recentFish.fishId && !claimedFishIds.has(item.userFishId)
        );
        const image = document.createElement("img");
        image.src = recentFish.sprite;
        image.alt = recentFish.species;
        image.draggable = false;
        slot.appendChild(image);
        slot.dataset.sprite = recentFish.sprite;
        slot.dataset.species = recentFish.species;
        slot.dataset.description = recentFish.description ?? "";
        slot.dataset.acquiredAt = recentFish.acquiredAt ?? "";
        slot.dataset.funFacts = JSON.stringify(recentFish.funFacts ?? []);
        slot.dataset.height = String(recentFish.height ?? "");
        slot.dataset.width = String(recentFish.width ?? "");

        if (!fish) {
            slot.classList.add("is-depleted");
            slot.title = `No more ${recentFish.species} in inventory`;
            return;
        }

        claimedFishIds.add(fish.userFishId);
        slot.classList.add("inventoryGrabbable");
        slot.disabled = false;
        slot.setAttribute("value", String(fish.userFishId));
        slot.setAttribute("value2", fish.fishId);
        slot.title = `Drag to place another ${recentFish.species}`;
    });
}

function renderRecentObjectShortcut(inventoryItems) {
    if (!Array.isArray(inventoryItems)) return;

    const slots = [...document.querySelectorAll(".editor-item-slot")];
    if (slots.length === 0 || slots.some(slot => !(slot instanceof HTMLButtonElement))) return;

    let recentObjectList = [];
    try {
        const storedObjects = localStorage.getItem(getRecentObjectStorageKey());
        const parsedObjects = storedObjects ? JSON.parse(storedObjects) : [];
        recentObjectList = Array.isArray(parsedObjects) ? parsedObjects : parsedObjects ? [parsedObjects] : [];
    } catch (error) {
        console.error("Could not load the recent aquarium objects.", error);
    }

    const isWaterLayer = document.body.dataset.editorLayerType === "water";
    recentObjectList = recentObjectList.filter(recentObject => {
        if (!recentObject || typeof recentObject !== "object") return false;

        const inventoryItem = inventoryItemsCache?.find(candidate =>
            String(candidate.itemId) === String(recentObject.itemId)
        );
        const isFloating = inventoryItem?.isFloating ?? recentObject.isFloating;
        return typeof isFloating === "boolean" && isFloating === isWaterLayer;
    });

    const claimedUserItemIds = new Set();
    slots.forEach((slot, index) => {
        const recentObject = recentObjectList[index];
        if (!recentObject?.itemId || !recentObject?.sprite || !recentObject?.gridSpace || !recentObject?.name) {
            return;
        }

        const item = inventoryItems.find(candidate =>
            String(candidate.itemId) === String(recentObject.itemId)
                && !claimedUserItemIds.has(String(candidate.userItemId))
        );
        const image = document.createElement("img");
        image.src = recentObject.sprite;
        image.alt = recentObject.name;
        image.draggable = false;
        slot.appendChild(image);
        slot.classList.add("is-object-slot");
        slot.dataset.itemId = recentObject.itemId;
        slot.dataset.sprite = recentObject.sprite;
        slot.dataset.gridSpace = recentObject.gridSpace;
        slot.dataset.name = recentObject.name;

        if (!item) {
            slot.classList.add("is-depleted");
            slot.title = `No more ${recentObject.name} in inventory`;
            return;
        }

        claimedUserItemIds.add(String(item.userItemId));
        slot.classList.add("inventoryObjectGrabbable");
        slot.disabled = false;
        slot.setAttribute("value", String(item.userItemId));
        slot.dataset.userItemId = String(item.userItemId);
        slot.dataset.isFloating = String(item.isFloating === true);
        slot.title = `Drag to place ${recentObject.name}`;
    });
}

function renderEditorRecentShortcuts() {
    clearEditorItemSlots();
    const category = document.body.dataset.editorLayerType === "sand" ? "objects" :
        document.body.dataset.editorLayerType === "fish" ? "fish" :
            document.body.dataset.editorInventoryCategory || "fish";
    if (category === "objects") {
        renderRecentObjectShortcut(getEditorLayerItems(inventoryItemsCache));
    } else {
        renderRecentFishShortcut(inventoryFishCache);
    }
}

function rememberRecentlyPlacedFish(source) {
    const fishId = source.getAttribute("value2");
    const sprite = source.dataset.sprite;
    const species = source.dataset.species;
    if (!fishId || !sprite || !species) {
        throw new Error("Cannot remember a recently placed fish because its display data is missing.");
    }

    const recentFish = {
        fishId,
        sprite,
        species,
        description: source.dataset.description ?? "",
        acquiredAt: source.dataset.acquiredAt ?? "",
        funFacts: JSON.parse(source.dataset.funFacts || "[]"),
        height: source.dataset.height ?? "",
        width: source.dataset.width ?? ""
    };

    try {
        const storedFish = localStorage.getItem(getRecentFishStorageKey());
        const parsedFish = storedFish ? JSON.parse(storedFish) : [];
        const recentFishList = Array.isArray(parsedFish) ? parsedFish : parsedFish ? [parsedFish] : [];
        recentFishList.unshift(recentFish);
        localStorage.setItem(getRecentFishStorageKey(), JSON.stringify(recentFishList.slice(0, 8)));
    } catch (error) {
        console.error("Could not save the recent aquarium fish.", error);
    }
}

function rememberRecentlyPlacedObject(source) {
    const recentObject = {
        itemId: source.dataset.itemId,
        sprite: source.dataset.sprite,
        gridSpace: source.dataset.gridSpace,
        name: source.dataset.name,
        isFloating: source.dataset.isFloating === "true"
    };
    if (!recentObject.itemId || !recentObject.sprite || !recentObject.gridSpace || !recentObject.name) {
        throw new Error("Cannot remember a recently placed object because its display data is missing.");
    }

    try {
        const storedObjects = localStorage.getItem(getRecentObjectStorageKey());
        const parsedObjects = storedObjects ? JSON.parse(storedObjects) : [];
        const recentObjectList = (Array.isArray(parsedObjects) ? parsedObjects : parsedObjects ? [parsedObjects] : [])
            .filter(item => item && typeof item === "object" && item.itemId);
        recentObjectList.unshift(recentObject);
        localStorage.setItem(getRecentObjectStorageKey(), JSON.stringify(recentObjectList.slice(0, 8)));
    } catch (error) {
        console.error("Could not save the recent aquarium object.", error);
    }
}

if (taskMenuLink) {
    taskMenuLink.addEventListener("click", event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        document.body.classList.add("task-menu-transition");
        const destination = new URL(taskMenuLink.href);
        const aquariumNumber = Number(document.body.dataset.aquariumNumber);
        if (isValidAquariumNumber(aquariumNumber)) {
            localStorage.setItem(selectedAquariumStorageKey, String(aquariumNumber));
            destination.searchParams.set("aquarium", String(aquariumNumber));
        }
        destination.searchParams.set("from", "aquarium");
        const transitionDuration = 950;
        window.setTimeout(() => window.location.assign(destination.href), transitionDuration);
    });
}

async function purchaseStoreFish(_id, item) {
    try {
        const x = Math.round(window.innerWidth / 2);
        const y = Math.round(window.innerHeight / 2);
        const query = new URLSearchParams({ fishId: _id, xCord: String(x), yCord: String(y) });
        const res = await fetch(`/Aquarium/PurchaseShopFish?${query}`, { method: "POST" });

        if (!res.ok) {
            let message = `Fish purchase failed (${res.status}).`;
            const responseText = await res.text();
            try {
                const error = JSON.parse(responseText);
                message = error.detail || error.title || responseText || message;
            } catch (error) {
                if (!(error instanceof SyntaxError)) throw error;
                if (responseText) message = responseText;
            }
            throw new Error(message);
        }

        const result = await res.json();
        coinBalance = result.remainingCoins;
        window.showExperienceReward(result.experienceAwarded);
        window.showExperienceLevelUp(result);
        showEditorInventoryPriority();
        await animateCoinSpend(result.coinsSpent, item || storePanel, result.remainingCoins);
        renderInventoryFish();
    } catch (error) {
        console.error("Could not purchase fish.", error);
        window.alert(error instanceof Error ? error.message : "Could not purchase fish. Please try again.");
    }
}

function showEditorInventoryPriority() {
    const badge = document.querySelector("#editorInventoryPriorityBadge");
    if (!badge) return;

    const alreadyVisible = !badge.hidden && badge.classList.contains("is-visible");
    badge.hidden = false;
    badge.classList.add("is-visible");

    if (!alreadyVisible) {
        badge.classList.remove("is-new-purchase");
        return;
    }

    badge.classList.remove("is-new-purchase");
    void badge.offsetWidth;
    badge.classList.add("is-new-purchase");
    badge.onanimationend = event => {
        if (event.animationName === "editor-inventory-priority-purchase") {
            badge.classList.remove("is-new-purchase");
        }
    };
}

async function purchaseStoreItem(_id, item) {
    const formData = new FormData();
    formData.append("itemId", _id);

    const res = await fetch(`/Aquarium/PurchaseShopItem?itemId=${_id}`, {
        method: 'POST',
        body: formData
    });

    if (!res.ok) {
        const message = (await res.text()).trim();
        throw new Error(message || `Item purchase failed (${res.status}).`);
    }

    const result = await res.json();
    coinBalance = result.remainingCoins;
    showEditorInventoryPriority();
    await animateCoinSpend(result.coinsSpent, item || storePanel, result.remainingCoins);
    renderInventoryItems();
}

function showStoreImageLoading(item) {
    const image = item.querySelector(".store-item-image > img");
    if (!image) return;

    const imageFrame = image.parentElement;
    imageFrame.classList.add("is-loading");
    let revealStarted = false;

    const revealLoadedImage = () => {
        if (revealStarted) return;
        revealStarted = true;

        if (typeof image.decode !== "function") {
            imageFrame.classList.remove("is-loading");
            return;
        }

        image.decode().then(() => {
            imageFrame.classList.remove("is-loading");
        }).catch(error => {
            console.error(`Could not decode store image "${image.alt}".`, error);
            imageFrame.classList.remove("is-loading");
        });
    };

    image.addEventListener("load", revealLoadedImage, { once: true });
    image.addEventListener("error", () => {
        console.error(`Could not load store image "${image.alt}".`);
        imageFrame.classList.remove("is-loading");
    }, { once: true });

    if (image.complete) {
        if (image.naturalWidth > 0) {
            revealLoadedImage();
        } else {
            image.dispatchEvent(new Event("error"));
        }
    }
}

function setLockedFishSilhouetteColor(silhouette, spriteUrl) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.addEventListener("load", () => {
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 32;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) {
            console.error(`Could not sample locked fish color for "${spriteUrl}": canvas is unavailable.`);
            return;
        }

        try {
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
            const colors = new Map();
            for (let index = 0; index < pixels.length; index += 4) {
                if (pixels[index + 3] < 128) continue;
                const red = pixels[index];
                const green = pixels[index + 1];
                const blue = pixels[index + 2];
                const key = `${red >> 4},${green >> 4},${blue >> 4}`;
                const sample = colors.get(key) || { count: 0, red: 0, green: 0, blue: 0 };
                sample.count++;
                sample.red += red;
                sample.green += green;
                sample.blue += blue;
                colors.set(key, sample);
            }

            const dominantColor = [...colors.values()].sort((first, second) => second.count - first.count)[0];
            if (!dominantColor) {
                console.error(`Could not sample locked fish color for "${spriteUrl}": sprite has no opaque pixels.`);
                return;
            }

            const color = [dominantColor.red, dominantColor.green, dominantColor.blue]
                .map(channel => Math.round(channel / dominantColor.count));
            silhouette.style.setProperty("--locked-fish-color", `rgb(${color.join(" ")})`);
        } catch (error) {
            console.error(`Could not sample locked fish color for "${spriteUrl}".`, error);
        }
    }, { once: true });
    image.addEventListener("error", () => {
        console.error(`Could not load locked fish sprite for color sampling: "${spriteUrl}".`);
    }, { once: true });
    image.src = spriteUrl;
}

window.refreshAquariumLevelRewards = async function (level) {
    if (!document.body.classList.contains("aquarium-page")) return;
    if (!Number.isSafeInteger(level) || level < 1) {
        throw new RangeError("Aquarium level must be a positive whole number.");
    }

    document.body.dataset.accountLevel = String(level);
    const objectsTab = document.querySelector("#storeObjectsTab");
    const objectStoreUnlockLevel = Number(document.body.dataset.objectStoreUnlockLevel);
    const unlockAll = document.body.dataset.unlockAllLevelRewards === "true";
    if (objectsTab) {
        objectsTab.hidden = !unlockAll && level < objectStoreUnlockLevel;
    }
    await renderStoreFish();
};

async function renderStoreItems() {
    try {

        const res = await fetch('/Aquarium/GetAllItems');

        if (!res.ok) {
            throw new Error("Failed to load items");
        }

        const items = await res.json();

        const storeContainer =
            document.querySelector("#storeObjects .store-items");

        if (!storeContainer) return;

        storeContainer.innerHTML = "";

        items.forEach(i => {

            const item = document.createElement("div");
            item.setAttribute("value", i._id)
            item.addEventListener("click", () => {
                purchaseStoreItem(i._id, item).catch(error => {
                    console.error("Could not purchase aquarium item.", error);
                    window.alert(error instanceof Error ? error.message : "Could not purchase aquarium item.");
                });
            });
            item.className = "store-item";

            item.innerHTML = `
            <div class="store-item-image">
                <img class="item-preview"
                     src="${i.sprite}"
                     loading="lazy"
                     decoding="async"
                     alt="${i.name}">
            </div>

            <div class="store-item-details">
                <p class="store-product-name">${i.name} </p>
                <span class="store-price"><img src="../img/coin.png" alt=""><span class="store-price-value">${i.price}</span></span>
            </div>`;

            showStoreImageLoading(item);
            storeContainer.appendChild(item);
        });

    }
    catch (err) {
        console.error(err);
    }
}

function updatePelletInventory(inventory) {
    for (const type of ["small", "large"]) {
        const count = inventory[type];
        if (!Number.isSafeInteger(count) || count < 0) {
            throw new TypeError(`The ${type} pellet inventory count is invalid.`);
        }
        pelletInventory[type] = count;
        const countLabel = document.querySelector(`[data-pellet-count="${type}"]`);
        if (countLabel) countLabel.textContent = String(count);
        const choice = document.querySelector(`.feeding-pellet-choice[data-pellet-type="${type}"]`);
        if (choice) choice.disabled = count === 0;
    }
}

async function loadPelletInventory() {
    const response = await fetch("/Aquarium/GetPelletInventory");
    if (!response.ok) {
        throw new Error(`Could not load pellet inventory (${response.status}).`);
    }
    updatePelletInventory(await response.json());
}

async function purchasePellet(type, storeItem) {
    const token = document.querySelector("#pelletActionToken input[name='__RequestVerificationToken']")?.value;
    if (!token) {
        throw new Error("Cannot purchase a pellet because the verification token is missing.");
    }

    const response = await fetch("/Aquarium/PurchasePellet", {
        method: "POST",
        body: new URLSearchParams({
            type,
            __RequestVerificationToken: token
        })
    });
    if (!response.ok) {
        const message = (await response.text()).trim();
        throw new Error(message || `Pellet purchase failed (${response.status}).`);
    }

    const result = await response.json();
    coinBalance = result.remainingCoins;
    updatePelletInventory(result);
    await animateCoinSpend(result.coinsSpent, storeItem, result.remainingCoins);
}

async function renderStoreFish() {
    try {

        const res = await fetch('/Aquarium/GetAllFish');

        if (!res.ok) {
            throw new Error("Failed to load fish");
        }

        const fish = await res.json();

        const storeContainer =
            document.querySelector("#storeFish .store-items");

        if (!storeContainer) return;

        storeContainer.innerHTML = "";
        const accountLevel = Number(document.body.dataset.accountLevel);
        const playerLevel = Number.isSafeInteger(accountLevel) && accountLevel > 0 ? accountLevel : 1;
        const unlockAllLevelRewards = document.body.dataset.unlockAllLevelRewards === "true";

        fish.forEach(f => {
            const item = document.createElement("div");
            item.className = "store-item";
            item.setAttribute("value", f._id);
            const species = typeof f.species === "string" ? f.species.trim().toLowerCase() : "";
            const fishRequiredLevel = species === "pink salmon" ? 2 : null;
            const requiredLevelValue = f.requiredLevel ?? f.RequiredLevel ?? fishRequiredLevel;
            const parsedRequiredLevel = requiredLevelValue == null ? null : Number(requiredLevelValue);
            const requiredLevel = Number.isSafeInteger(parsedRequiredLevel) ? parsedRequiredLevel : null;
            const locked = !unlockAllLevelRewards &&
                (f.isLocked === true || (requiredLevel !== null && playerLevel < requiredLevel));
            if (locked) {
                item.classList.add("store-item-locked");
                item.dataset.requiredLevel = String(requiredLevel);
                item.title = `Unlock at level ${requiredLevel}`;
            } else {
                item.addEventListener("click", () => purchaseStoreFish(f._id, item));
            }

            const imageFrame = document.createElement("div");
            imageFrame.className = "store-item-image";
            if (locked) {
                const silhouette = document.createElement("span");
                silhouette.className = "locked-fish-silhouette";
                silhouette.style.setProperty("--locked-fish-image", `url("${f.sprite}")`);
                setLockedFishSilhouetteColor(silhouette, f.sprite);
                imageFrame.append(silhouette);
            } else {
                const image = document.createElement("img");
                image.className = "fish-preview";
                image.src = f.sprite;
                image.loading = "lazy";
                image.decoding = "async";
                image.alt = f.species;
                imageFrame.append(image);
            }

            const details = document.createElement("div");
            details.className = "store-item-details";
            const name = document.createElement("p");
            name.className = "store-product-name";
            name.textContent = f.species;
            details.append(name);

            if (locked) {
                const lockGroup = document.createElement("span");
                lockGroup.className = "store-item-lock-group";
                const levelLabel = document.createElement("span");
                levelLabel.className = "store-item-lock-level";
                levelLabel.textContent = `LVL ${requiredLevel}`;
                const lock = document.createElement("span");
                lock.className = "store-item-lock-icon";
                lock.title = `Unlock at level ${requiredLevel}`;
                lock.innerHTML = `
                    <svg viewBox="0 0 24 24" focusable="false">
                        <path d="M7 10V7a5 5 0 0 1 10 0v3h1.5A1.5 1.5 0 0 1 20 11.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20.5v-9A1.5 1.5 0 0 1 5.5 10H7Zm2 0h6V7a3 3 0 0 0-6 0v3Zm3 4a2 2 0 0 0-1 3.732V19h2v-1.268A2 2 0 0 0 12 14Z"/>
                    </svg>`;
                lockGroup.append(levelLabel, lock);
                details.append(lockGroup);
            } else {
                const price = document.createElement("span");
                price.className = "store-price";
                const coinIcon = document.createElement("img");
                coinIcon.src = "../img/coin.png";
                coinIcon.alt = "";
                const priceValue = document.createElement("span");
                priceValue.className = "store-price-value";
                priceValue.textContent = String(f.price);
                price.append(coinIcon, priceValue);
                details.append(price);
            }

            item.append(imageFrame, details);
            if (!locked) showStoreImageLoading(item);
            storeContainer.appendChild(item);
        });

    }
    catch (err) {
        console.error(err);
    }
}

function getEditorLayerItems(items) {
    if (!Array.isArray(items)) return [];

    const layerType = document.body.dataset.editorLayerType;
    if (layerType !== "water" && layerType !== "sand") return items;

    const isWaterLayer = layerType === "water";
    return items.filter(item => item.isFloating === isWaterLayer);
}

function renderEditorInventoryItems() {
    if (!Array.isArray(inventoryItemsCache)) return;

    const inventoryContainer =
        document.querySelector("#editorInventoryPanel #inventoryObjects .store-items");
    if (!inventoryContainer) return;

    inventoryContainer.replaceChildren();

    const items = getEditorLayerItems(inventoryItemsCache);
    const emptyState = document.querySelector("#editorInventoryObjectsEmpty");
    if (emptyState) emptyState.hidden = items.length > 0;

    items.forEach(i => {
        const item = document.createElement("div");
        item.className = "store-item";
        item.setAttribute("value", i.userItemId);
        item.dataset.itemId = i.itemId;
        item.dataset.sprite = i.sprite;
        item.dataset.gridSpace = i.gridSpace;
        item.dataset.name = i.name;
        item.dataset.isFloating = String(i.isFloating === true);
        item.classList.toggle("is-anchor", /\banchor\b/i.test(i.name));
        item.classList.add("inventoryObjectGrabbable");

        item.innerHTML = `
            <div class="store-item-image">
                <img class="item-preview"
                     src="${i.sprite}"
                     loading="lazy"
                     decoding="async"
                     alt="${i.name}">
            </div>

            <div class="store-item-details">
                <p class="store-product-name">${i.name}</p>
            </div>`;

        showStoreImageLoading(item);
        inventoryContainer.appendChild(item);
    });
}

async function renderInventoryItems() {
    try {
        const res = await fetch('/Aquarium/GetUserItems');
        if (!res.ok) {
            throw new Error("Failed to load item");
        }

        inventoryItemsCache = await res.json();
        renderEditorRecentShortcuts();
        renderEditorInventoryItems();
    }
    catch (err) {
        console.error(err);
    }
}

async function renderInventoryFish() {
    try {

        const res = await fetch('/Aquarium/GetUserFish');

        if (!res.ok) {
            throw new Error("Failed to load fish");
        }

        const fish = await res.json();
        inventoryFishCache = fish;
        renderEditorRecentShortcuts();

        const inventoryContainer =
            document.querySelector("#editorInventoryPanel #inventoryFish .store-items");

        if (!inventoryContainer) return;

        inventoryContainer.innerHTML = "";

        const emptyState = document.querySelector("#editorInventoryFishEmpty");
        if (emptyState) emptyState.hidden = fish.length > 0;

        const fishStacks = [...fish.reduce((stacks, ownedFish) => {
            const stack = stacks.get(ownedFish.fishId) ?? [];
            stack.push(ownedFish);
            stacks.set(ownedFish.fishId, stack);
            return stacks;
        }, new Map()).values()];

        fishStacks.forEach(stack => {
            const f = stack[0];
            const item = document.createElement("div");
            item.className = "store-item inventoryGrabbable";
            item.setAttribute("value", f.userFishId);
            item.setAttribute("value2", f.fishId);
            item.dataset.sprite = f.sprite;
            item.dataset.species = f.species;
            item.dataset.description = f.description ?? "";
            item.dataset.acquiredAt = f.acquiredAt ?? "";
            item.dataset.funFacts = JSON.stringify(f.funFacts ?? []);
            item.dataset.height = String(f.height ?? "");
            item.dataset.width = String(f.width ?? "");

            item.innerHTML = `
            <div class="store-item-image">
                <img class="fish-preview"
                     src="${f.sprite}"
                     draggable="false"
                     loading="lazy"
                     decoding="async"
                     alt="${f.species}">
            </div>

            <div class="store-item-details">
                <p class="store-product-name">${f.species}</p>
                ${stack.length > 1 ? `<span class="inventory-fish-count">x${stack.length}</span>` : ""}
            </div>
            <span class="inventory-drag-indicator"><i></i><i></i><i></i></span>`;

            showStoreImageLoading(item);
            inventoryContainer.appendChild(item);
        });

    }
    catch (err) {
        console.error(err);
    }
}

if (document.body.classList.contains("aquarium-page")) {
    renderInventoryFish();
    renderInventoryItems();
    renderStoreFish();
    renderStoreItems();
    void loadPelletInventory().catch(error => {
        console.error("Could not load the pellet inventory.", error);
    });
    const hideButton = document.querySelector("#aquariumHideButton");
    const hideExitButton = document.querySelector("#aquariumHideExit");
    const actionsButton = document.querySelector("#actionsBtn");
    const hideModeTime = document.querySelector("#hideModeTime");
    const hideModeDate = document.querySelector("#hideModeDate");
    const feedingControls = document.querySelector("#feedingControls");
    const feedingBagButton = document.querySelector("#feedingBagButton");
    const feedingPelletPicker = document.querySelector("#feedingPelletPicker");
    const feedingStatus = document.querySelector("#feedingStatus");
    const heldPelletPreview = document.querySelector("#heldPelletPreview");
    const isAndroidVersion = /Android/i.test(navigator.userAgent) || Boolean(window.InnerTideAndroid);
    if (isAndroidVersion) document.body.classList.add("android-version");
    let pelletDropPending = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let hideModeClockInterval;
    let hideTransitionTimeout = 0;
    let hideTransitionInProgress = false;
    let showTransitionTimeout = 0;
    let showTransitionInProgress = false;
    let restoreAndroidFullscreenAfterHide = false;
    let feedingControlsTransitionId = 0;
    let feedingControlsExitTimeout = 0;

    function showFeedingControls() {
        if (!feedingControls) return;

        const transitionId = ++feedingControlsTransitionId;
        window.clearTimeout(feedingControlsExitTimeout);
        feedingControlsExitTimeout = 0;
        feedingControls.hidden = false;
        window.requestAnimationFrame(() => {
            if (transitionId === feedingControlsTransitionId
                && document.body.classList.contains("aquarium-feeding-mode")) {
                feedingControls.classList.add("is-visible");
            }
        });
    }

    function hideFeedingControls() {
        if (!feedingControls) return;

        const transitionId = ++feedingControlsTransitionId;
        window.clearTimeout(feedingControlsExitTimeout);
        feedingControlsExitTimeout = 0;
        feedingControls.classList.remove("is-visible");
        feedingControlsExitTimeout = window.setTimeout(() => {
            if (transitionId !== feedingControlsTransitionId
                || document.body.classList.contains("aquarium-feeding-mode")) return;
            feedingControls.hidden = true;
            feedingControlsExitTimeout = 0;
        }, 650);
    }

    const updateHideModeClock = () => {
        const now = new Date();
        hideModeTime.dateTime = now.toISOString();
        const timeParts = new Intl.DateTimeFormat(undefined, {
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit"
        }).formatToParts(now);
        hideModeTime.replaceChildren(...timeParts.map(part => {
            if (part.type !== "dayPeriod") return document.createTextNode(part.value);
            const period = document.createElement("span");
            period.className = "hide-mode-clock-period";
            period.textContent = part.value;
            return period;
        }));
        hideModeDate.textContent = new Intl.DateTimeFormat(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric"
        }).format(now);
    };

    function updateHeldPelletPreview() {
        if (!heldPelletPreview || !heldFeedingPelletType) return;
        const fishContainer = document.querySelector("#fishContainer");
        const bounds = fishContainer?.getBoundingClientRect();
        if (!bounds) return;
        heldPelletPreview.style.left = `${lastPointerX}px`;
        heldPelletPreview.style.top = `${lastPointerY}px`;
    }

    function exitFeedingMode() {
        playAquariumMenuSound(false);
        document.body.classList.remove("aquarium-feeding-mode");
        heldFeedingPelletType = null;
        dropFeedingPellet = null;
        if (heldPelletPreview) heldPelletPreview.hidden = true;
        if (feedingPelletPicker) feedingPelletPicker.hidden = true;
        hideFeedingControls();
        if (hideExitButton) {
            hideExitButton.hidden = true;
            const icon = hideExitButton.querySelector(".aquarium-icon-frame img");
            if (icon) icon.src = "../img/open_crab.png";
            hideExitButton.querySelector(".aquarium-menu-label").textContent = "Show";
        }
        fishList.forEach(fish => {
            const isFinishingPellet = fish.pauseUntil > performance.now();
            if (!isFinishingPellet) {
                fish.foodTarget = null;
                fish.feedingBoostMultiplier = 1;
                fish.pauseUntil = 0;
                fish.speed = fish.cruiseSpeed;
                if (fish.heartTimeoutId) {
                    window.clearTimeout(fish.heartTimeoutId);
                    fish.heartTimeoutId = 0;
                }
                const bounds = getFishSwimBounds(fish.element.parentElement, fish.element);
                fish.targetX = randomRange(0, bounds.maxX);
                fish.targetY = randomRange(0, bounds.maxY);
            }
        });
        if (feedingStatus) feedingStatus.textContent = "";
        startAquariumAnimation();
    }

    dropFeedingPellet = async event => {
        if (!heldFeedingPelletType || pelletDropPending) return;
        pelletDropPending = true;
        try {
            const fishContainer = document.querySelector("#fishContainer");
            const bounds = fishContainer?.getBoundingClientRect();
            const token = document.querySelector("#pelletActionToken input[name='__RequestVerificationToken']")?.value;
            if (!fishContainer || !bounds || !token) {
                throw new Error("Cannot drop a pellet because the aquarium or verification token is unavailable.");
            }

            const x = event.clientX - bounds.left;
            const y = event.clientY - bounds.top;
            if (x < 0 || x > bounds.width || y < 0 || y > bounds.height) return;
            if (fishList.length === 0) {
                if (feedingStatus) feedingStatus.textContent = "Add a fish to your aquarium before feeding.";
                return;
            }
            const reachable = fishList.some(fish => {
                const swimBounds = getFishSwimBounds(fishContainer, fish.element);
                return x >= fish.element.offsetWidth / 2
                    && x <= swimBounds.maxX + fish.element.offsetWidth / 2;
            });
            if (!reachable) {
                if (feedingStatus) feedingStatus.textContent = "Drop the pellet within the aquarium.";
                return;
            }

            if (feedingStatus) feedingStatus.textContent = "Dropping pellet...";
            const response = await fetch("/Aquarium/UsePellet", {
                method: "POST",
                body: new URLSearchParams({
                    type: heldFeedingPelletType,
                    __RequestVerificationToken: token
                })
            });
            if (!response.ok) {
                const message = (await response.text()).trim();
                throw new Error(message || `Could not drop pellet (${response.status}).`);
            }

            const type = heldFeedingPelletType;
            const result = await response.json();
            updatePelletInventory(result);
            window.showExperienceReward(result.experienceAwarded);
            window.showExperienceLevelUp(result);
            const pelletRadius = type === "small" ? 5 : 9;
            const sandSurfaceY = sand2.offsetTop - fishContainer.offsetTop + sand2.offsetHeight * .18;
            const restY = Math.min(bounds.height - pelletRadius, sandSurfaceY);
            const startY = Math.min(y, restY);
            const pelletElement = document.createElement("span");
            pelletElement.className = `fish-food-pellet ${type}`;
            pelletElement.style.left = `${x}px`;
            pelletElement.style.top = `${startY}px`;
            fishContainer.appendChild(pelletElement);
            aquariumFoodPellets.push({ type, x, y: startY, restY, element: pelletElement });
            heldFeedingPelletType = null;
            if (heldPelletPreview) heldPelletPreview.hidden = true;
            if (feedingStatus) feedingStatus.textContent = "Pellet dropped. Waiting for a fish to notice it.";
            startAquariumAnimation();
        } catch (error) {
            console.error("Could not drop a fish pellet.", error);
            if (feedingStatus) {
                feedingStatus.textContent = error instanceof Error ? error.message : "Could not drop pellet.";
            }
        } finally {
            pelletDropPending = false;
        }
    };

    if (hideButton && hideExitButton && hideModeTime && hideModeDate) {
        hideButton.addEventListener("click", () => {
            if (document.body.classList.contains("editor-mode")) {
                const isolateLayers = document.body.classList.toggle("editor-isolate-layer");
                const label = hideButton.querySelector(".aquarium-menu-label");
                if (label) label.textContent = isolateLayers ? "Show Other Layers" : "Hide Other Layers";
                const icon = hideButton.querySelector(".aquarium-icon-frame img");
                if (icon) icon.src = isolateLayers ? "../img/open_crab.png" : "../img/close_crab.png";
                playSideNavigationSound(isolateLayers ? "right" : "left");
                return;
            }

            if (hideTransitionInProgress) return;
            const hideButtonIconFrame = hideButton.querySelector(".aquarium-icon-frame");
            if (!hideButtonIconFrame) {
                throw new Error("Cannot animate aquarium hide mode because its icon is missing.");
            }

            playSideNavigationSound("right");
            hideTransitionInProgress = true;
            hideButton.disabled = true;
            hideButton.classList.add("is-hiding");

            const startHideMode = () => {
                if (!hideTransitionInProgress) return;

                hideTransitionInProgress = false;
                window.clearTimeout(hideTransitionTimeout);
                hideTransitionTimeout = 0;
                hideButtonIconFrame.removeEventListener("animationend", onHideButtonBounceEnd);
                if (isAndroidVersion
                    && document.fullscreenElement
                    && typeof document.exitFullscreen === "function"
                    && typeof document.documentElement.requestFullscreen === "function") {
                    restoreAndroidFullscreenAfterHide = true;
                    document.exitFullscreen().catch(error => {
                        restoreAndroidFullscreenAfterHide = false;
                        console.error("Could not exit fullscreen to show the Android status bar.", error);
                    });
                }
                window.InnerTideAndroid?.setHideMode(true);
                if (!isAndroidVersion) {
                    updateHideModeClock();
                    hideModeClockInterval = window.setInterval(updateHideModeClock, 1000);
                }
                hideExitButton.hidden = false;
                window.requestAnimationFrame(() => {
                    document.body.classList.add("aquarium-hide-mode");
                    hideExitButton.focus({ preventScroll: true });
                });
            };
            const onHideButtonBounceEnd = event => {
                if (event.target !== hideButtonIconFrame
                    || event.animationName !== "aquarium-hide-button-bounce") return;
                startHideMode();
            };

            hideButtonIconFrame.addEventListener("animationend", onHideButtonBounceEnd);
            hideTransitionTimeout = window.setTimeout(startHideMode, 720);
        });

        hideExitButton.addEventListener("click", () => {
            if (pelletDropPending) return;
            if (document.body.classList.contains("aquarium-feeding-mode")) {
                exitFeedingMode();
                actionsButton?.focus();
                return;
            }

            if (!document.body.classList.contains("aquarium-hide-mode") || showTransitionInProgress) return;
            const showButtonIconFrame = hideExitButton.querySelector(".aquarium-icon-frame");
            if (!showButtonIconFrame) {
                throw new Error("Cannot animate aquarium show mode because its icon is missing.");
            }

            playSideNavigationSound("left");
            showTransitionInProgress = true;
            hideExitButton.classList.add("is-showing");
            if (restoreAndroidFullscreenAfterHide) {
                restoreAndroidFullscreenAfterHide = false;
                document.documentElement.requestFullscreen().catch(error => {
                    console.error("Could not restore fullscreen after hide mode.", error);
                });
            }

            const finishShowMode = () => {
                if (!showTransitionInProgress) return;

                showTransitionInProgress = false;
                window.clearTimeout(showTransitionTimeout);
                showTransitionTimeout = 0;
                showButtonIconFrame.removeEventListener("animationend", onShowButtonBounceEnd);
                window.clearInterval(hideModeClockInterval);
                document.body.classList.remove("aquarium-hide-mode");
                window.InnerTideAndroid?.setHideMode(false);
                hideButton.classList.remove("is-hiding");
                hideButton.disabled = false;
                hideButton.focus({ preventScroll: true });
                window.setTimeout(() => {
                    hideExitButton.classList.remove("is-showing");
                    hideExitButton.hidden = true;
                }, 400);
            };
            const onShowButtonBounceEnd = event => {
                if (event.target !== showButtonIconFrame
                    || event.animationName !== "aquarium-hide-show-button-bounce") return;
                finishShowMode();
            };

            showButtonIconFrame.addEventListener("animationend", onShowButtonBounceEnd);
            showTransitionTimeout = window.setTimeout(finishShowMode, 720);
        });

        actionsButton?.addEventListener("click", () => {
            if (document.body.classList.contains("editor-mode") || !feedingControls) return;
            if (document.body.classList.contains("aquarium-feeding-mode")) return;
            closeActiveAquariumMenu?.();
            playAquariumMenuSound(true);
            document.body.classList.add("aquarium-feeding-mode");
            hideExitButton.hidden = false;
            const icon = hideExitButton.querySelector(".aquarium-icon-frame img");
            if (icon) icon.src = "../img/close_icon.png";
            hideExitButton.querySelector(".aquarium-menu-label").textContent = "";
            showFeedingControls();
        });
    }

    feedingBagButton?.addEventListener("click", () => {
        if (!feedingPelletPicker) return;
        feedingPelletPicker.hidden = !feedingPelletPicker.hidden;
    });

    feedingPelletPicker?.addEventListener("click", event => {
        const choice = event.target instanceof Element
            ? event.target.closest(".feeding-pellet-choice")
            : null;
        const type = choice?.dataset.pelletType;
        if (type !== "small" && type !== "large") return;
        if (pelletInventory[type] < 1) return;

        heldFeedingPelletType = type;
        if (heldPelletPreview) {
            heldPelletPreview.className = `held-pellet-preview ${type}`;
            heldPelletPreview.hidden = false;
            updateHeldPelletPreview();
        }
        feedingPelletPicker.hidden = true;
        if (feedingStatus) feedingStatus.textContent = `Holding a ${type} pellet. Click in the tank to drop it.`;
    });

    document.addEventListener("pointermove", event => {
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        if (heldFeedingPelletType) updateHeldPelletPreview();
    });

    const enteredFromSelector = document.body.classList.contains("aquarium-selector-enter");
    window.requestAnimationFrame(() => {
        document.body.classList.remove("aquarium-enter");
        window.setTimeout(() => {
            document.body.classList.add("aquarium-ready");
            playSideTabEntranceSound();
            document.body.classList.remove("aquarium-new-enter");
            if (enteredFromSelector) {
                window.setTimeout(() => {
                    document.body.classList.remove("aquarium-selector-enter");
                }, 850);
            }
        }, enteredFromSelector ? 650 : 1000);
    });
}

function initializeAquariumMenu(button, panel, backdrop, catalogPrefix, loadContent) {
    if (!button || !panel || !backdrop) return;

    const tabs = panel.querySelector(".store-tabs");
    let setOpen;
    let contentLoaded = false;

    function setCategory(category) {
        const tabsInPanel = [...tabs.querySelectorAll(".store-tab:not([hidden])")];
        const selectedIndex = tabsInPanel.findIndex(tab => tab.dataset.category === category);
        if (selectedIndex < 0) return;
        tabsInPanel.forEach(tab => {
            const selected = tab.dataset.category === category;
            tab.classList.toggle("active", selected);
            tab.dataset.position = selected
                ? "center"
                : (tabsInPanel.indexOf(tab) + tabsInPanel.length - selectedIndex) % tabsInPanel.length === 1
                    ? "right"
                    : "left";
        });

        panel.querySelectorAll(".store-catalog").forEach(catalog => {
            catalog.hidden = catalog.id !== `${catalogPrefix}${category[0].toUpperCase()}${category.slice(1)}`;
        });
    }

    setOpen = (open, restoreFocus = true) => {
        button.classList.toggle("is-open", open);
        if (open || restoreFocus) playAquariumMenuSound(open);

        if (open) {
            if (!contentLoaded && loadContent) {
                contentLoaded = true;
                loadContent();
            }
            if (closeActiveAquariumMenu) {
                closeActiveAquariumMenu();
            }
            closeActiveAquariumMenu = () => setOpen(false, false);
            panel.hidden = false;
            backdrop.hidden = false;
            void panel.offsetWidth;
            panel.classList.add("is-open");
            backdrop.classList.add("is-open");
            tabs.querySelector(".store-tab.active")?.focus();
            return;
        }

        panel.classList.remove("is-open");
        backdrop.classList.remove("is-open");
        closeActiveAquariumMenu = null;
        window.setTimeout(() => {
            if (!panel.classList.contains("is-open")) {
                panel.hidden = true;
                backdrop.hidden = true;
            }
        }, 380);
        if (restoreFocus) button.focus();
    };

    setCategory("fish");
    button.addEventListener("click", () => {
        setOpen(!button.classList.contains("is-open"));
    });
    backdrop.addEventListener("pointerdown", () => {
        if (panel.classList.contains("is-open")) setOpen(false);
    });
    document.addEventListener("pointerdown", event => {
        const path = event.composedPath();
        if (
            panel.classList.contains("is-open") &&
            !path.includes(panel) &&
            !path.includes(button)
        ) {
            setOpen(false);
        }
    }, true);
    tabs.addEventListener("click", event => {
        const tab = event.target instanceof Element
            ? event.target.closest(".store-tab")
            : null;

        if (!tab || !tabs.contains(tab)) return;

        const category = tab.dataset.category;

        if (!tabs.querySelector(`.store-tab[data-category="${category}"]`)) return;

        if (!tab.classList.contains("active")) {
            playSideNavigationSound(tab.dataset.position);
        }

        setCategory(category);
    });
    window.addEventListener("keydown", event => {
        if (event.key === "Escape" && !panel.hidden) setOpen(false);
    });
}

const storeObjectsTab = document.querySelector("#storeObjectsTab");
const accountLevel = Number(document.body.dataset.accountLevel);
const objectStoreUnlockLevel = Number(document.body.dataset.objectStoreUnlockLevel);
const unlockAllLevelRewards = document.body.dataset.unlockAllLevelRewards === "true";
if (storeObjectsTab) {
    storeObjectsTab.hidden = !unlockAllLevelRewards && accountLevel < objectStoreUnlockLevel;
}
initializeAquariumMenu(storeBtn, storePanel, storeBackdrop, "store");
document.querySelectorAll(".pellet-store-item").forEach(item => {
    item.addEventListener("click", () => {
        void purchasePellet(item.dataset.pelletType, item).catch(error => {
            console.error("Could not purchase a fish pellet.", error);
            window.alert(error instanceof Error ? error.message : "Could not purchase pellet.");
        });
    });
});

const editorInventoryHeading = document.querySelector("#editorInventoryHeading");
const editorLayerMenu = document.querySelector("#editorLayerMenu");
if (editorBtn && editorToolbar && editorCloseButton && editorLayerMenu && editorMoreItems && editorForegroundLabel && editorForegroundNumber && editorInventoryPanel && editorInventoryBackdrop && editorInventoryHeading) {
    let editorOpen = false;
    let editorInventoryOpen = false;
    const editorLayers = [
        { id: "water-1", name: "Back Water", type: "water", storageKey: "Water Level", objectLayer: 3, sandLayer: null },
        { id: "water-2", name: "Center Water", type: "water", storageKey: "Water Level", objectLayer: 4, sandLayer: null },
        { id: "water-3", name: "Top Water", type: "water", storageKey: "Water Level", objectLayer: 5, sandLayer: null },
        { id: "fish", name: "Fish", type: "fish", storageKey: "Water Level", objectLayer: null, sandLayer: null },
        { id: "sand-1", name: "Back Sand", type: "sand", storageKey: "Back Sand", objectLayer: 0, sandLayer: 0 },
        { id: "sand-2", name: "Center Sand", type: "sand", storageKey: "Center Sand", objectLayer: 1, sandLayer: 1 },
        { id: "sand-3", name: "Top Sand", type: "sand", storageKey: "Top Sand", objectLayer: 2, sandLayer: 2 }
    ];
    let activeEditorLayer = 0;
    const editorLayerOptions = [...editorLayerMenu.querySelectorAll(".editor-layer-option")];
    const editorForegroundName = document.querySelector("#editorForegroundName");
    const editorInventoryTabs = editorInventoryPanel.querySelector(".editor-inventory-tabs");
    const editorHideOtherLayersButton = document.querySelector("#aquariumHideButton");
    let editorInventoryCategory = "fish";
    const closeEditorInventoryMenu = () => setEditorInventoryOpen(false, false);
    function setEditorLayer(layer) {
        if (layer !== activeEditorLayer) {
            playSideNavigationSound(layer > activeEditorLayer ? "right" : "left");
            activeEditorLayer = layer;
        }
        const selectedLayer = editorLayers[layer];
        editorForegroundNumber.textContent = String(layer + 1);
        editorForegroundName.textContent = selectedLayer.name;
        document.body.dataset.editorLayer = selectedLayer.id;
        document.body.dataset.editorLayerName = selectedLayer.name;
        document.body.dataset.editorLayerType = selectedLayer.type;
        document.body.dataset.editorLayerStorageKey = selectedLayer.storageKey;
        document.body.dataset.editorObjectLayer = selectedLayer.objectLayer == null ? "" : String(selectedLayer.objectLayer);
        document.body.dataset.editorSandLayer = selectedLayer.sandLayer == null ? "" : String(selectedLayer.sandLayer);
        document.querySelectorAll(".sand-object-grid").forEach(grid => {
            grid.classList.toggle("is-active", selectedLayer.objectLayer != null && Number(grid.dataset.sandLayer) === selectedLayer.objectLayer);
        });
        const selectedSandElementId = selectedLayer.sandLayer === 0 ? "sand2" :
            selectedLayer.sandLayer === 1 ? "sand-layer" :
                selectedLayer.sandLayer === 2 ? "sand" : null;
        document.querySelectorAll(".sand-object-grid, #sand, #sand-layer, #sand2, #fishContainer").forEach(element => {
            const isSelectedGrid = element.classList.contains("sand-object-grid")
                && selectedLayer.objectLayer != null
                && Number(element.dataset.sandLayer) === selectedLayer.objectLayer;
            element.classList.toggle(
                "is-isolation-visible",
                isSelectedGrid || element.id === selectedSandElementId || (selectedLayer.type === "fish" && element.id === "fishContainer")
            );
        });
        const gridOverlay = document.querySelector(".sand-grid-overlay");
        gridOverlay?.classList.toggle("is-visible", selectedLayer.type === "water" || selectedLayer.sandLayer != null);
        gridOverlay?.classList.toggle("is-water-visible", selectedLayer.type === "water");
        editorLayerOptions.forEach((option, index) => {
            const isSelected = index === layer;
            option.classList.toggle("is-selected", isSelected);
        });
        setEditorInventoryCategory(
            selectedLayer.type === "sand" || selectedLayer.type === "water" ? "objects" :
                selectedLayer.type === "fish" ? "fish" : editorInventoryCategory
        );
        renderEditorRecentShortcuts();
        renderEditorInventoryItems();
    }

    function setAquariumFishFrozen(frozen) {
        fishList.forEach(fish => {
            if (!fish.element.isConnected) return;

            if (frozen) {
                fish.moving = false;
                fish.element.style.left = `${fish.x}px`;
                fish.element.style.top = `${fish.y}px`;
                freezeAquariumFishVisual(fish);
                return;
            }

            restoreAquariumFishVisual(fish);
            const swimBounds = getFishSwimBounds(fish.element.parentElement, fish.element);
            fish.targetX = randomRange(0, swimBounds.maxX);
            fish.targetY = randomRange(0, swimBounds.maxY);
            fish.moving = true;
        });
        if (!frozen) startAquariumAnimation();
    }

    function setEditorInventoryCategory(category) {
        editorInventoryCategory = category;
        document.body.dataset.editorInventoryCategory = category;
        const layerType = document.body.dataset.editorLayerType;
        const requiredCategory = layerType === "sand" || layerType === "water" ? "objects" :
            document.body.dataset.editorLayerType === "fish" ? "fish" : null;
        editorInventoryTabs.hidden = requiredCategory !== null;
        editorInventoryTabs.querySelectorAll(".store-tab").forEach(tab => {
            const selected = tab.dataset.category === category;
            tab.classList.toggle("active", selected);
            tab.dataset.position = selected ? "center" : category === "fish" ? "right" : "left";
            tab.hidden = requiredCategory !== null && tab.dataset.category !== requiredCategory;
        });
        editorInventoryPanel.querySelectorAll(".editor-inventory-catalog-frame").forEach(frame => {
            frame.hidden = frame.id !== `editorInventory${category[0].toUpperCase()}${category.slice(1)}Frame`;
        });
    }

    function setEditorInventoryOpen(open, restoreFocus = true) {
        editorInventoryOpen = open;
        if (open) {
            document.body.classList.add("editor-inventory-open");
            if (editorHideOtherLayersButton) editorHideOtherLayersButton.disabled = true;
        }
        editorMoreItems.classList.toggle("is-open", open);
        if (open || restoreFocus) playAquariumMenuSound(open);

        if (open) {
            if (closeActiveAquariumMenu) closeActiveAquariumMenu();
            void Promise.all([renderInventoryFish(), renderInventoryItems()]);
            editorInventoryHeading.hidden = false;
            editorInventoryPanel.hidden = false;
            editorInventoryBackdrop.hidden = false;
            void editorInventoryPanel.offsetWidth;
            editorInventoryPanel.classList.add("is-open");
            editorInventoryHeading.classList.add("is-open");
            editorInventoryBackdrop.classList.add("is-open");
            closeActiveAquariumMenu = closeEditorInventoryMenu;
            editorInventoryPanel.querySelector(".store-tab.active")?.focus();
            return;
        }

        if (closeActiveAquariumMenu === closeEditorInventoryMenu) {
            closeActiveAquariumMenu = null;
        }
        editorInventoryPanel.classList.remove("is-open");
        editorInventoryHeading.classList.remove("is-open");
        editorInventoryBackdrop.classList.remove("is-open");
        window.setTimeout(() => {
            if (!editorInventoryOpen) {
                editorInventoryHeading.hidden = true;
                editorInventoryPanel.hidden = true;
                editorInventoryBackdrop.hidden = true;
                document.body.classList.remove("editor-inventory-open");
                if (editorHideOtherLayersButton) editorHideOtherLayersButton.disabled = false;
            }
        }, 380);
        if (restoreFocus && editorOpen) editorMoreItems.focus();
    }
    setEditorLayer(0);

    function setEditorOpen(open, restoreFocus = true) {
        editorOpen = open;
        if (!open) cancelObjectDrag();
        editorBtn.classList.toggle("is-open", open);
        if (open || restoreFocus) playAquariumMenuSound(open);

        if (open) {
            const editorPriorityBadge = document.querySelector("#editorInventoryPriorityBadge");
            if (editorPriorityBadge) {
                editorPriorityBadge.classList.remove("is-visible", "is-new-purchase");
                editorPriorityBadge.onanimationend = null;
                editorPriorityBadge.hidden = true;
            }
            if (closeActiveAquariumMenu) closeActiveAquariumMenu();
            setAquariumFishFrozen(true);
            editorToolbar.hidden = false;
            editorToolbar.removeAttribute("inert");
            void editorToolbar.offsetWidth;
            editorToolbar.classList.add("is-visible");
            editorLayerMenu.hidden = false;
            editorLayerMenu.removeAttribute("inert");
            void editorLayerMenu.offsetWidth;
            editorLayerMenu.classList.add("is-visible");
            document.body.classList.add("editor-mode");
            document.body.classList.remove("editor-isolate-layer");
            const hideButtonLabel = document.querySelector("#aquariumHideButton .aquarium-menu-label");
            const hideButton = document.querySelector("#aquariumHideButton");
            if (hideButtonLabel) hideButtonLabel.textContent = "Hide Other Layers";
            const hideButtonIcon = hideButton?.querySelector(".aquarium-icon-frame img");
            if (hideButtonIcon) hideButtonIcon.src = "../img/close_crab.png";
            editorCloseButton.focus();
            return;
        }

        if (editorInventoryOpen) setEditorInventoryOpen(false, false);
        editorToolbar.classList.remove("is-visible");
        editorToolbar.setAttribute("inert", "");
        editorLayerMenu.classList.remove("is-visible");
        editorLayerMenu.setAttribute("inert", "");
        document.body.classList.remove("editor-mode");
        setAquariumFishFrozen(false);
        window.setTimeout(() => {
            if (!editorOpen) {
                editorToolbar.hidden = true;
                editorLayerMenu.hidden = true;
                showPendingAquariumCompletionPopup();
            }
        }, 380);
        if (restoreFocus) editorBtn.focus();
        document.body.classList.remove("editor-isolate-layer");
        const hideButtonLabel = document.querySelector("#aquariumHideButton .aquarium-menu-label");
        const hideButton = document.querySelector("#aquariumHideButton");
        if (hideButtonLabel) hideButtonLabel.textContent = "Hide";
        const hideButtonIcon = hideButton?.querySelector(".aquarium-icon-frame img");
        if (hideButtonIcon) hideButtonIcon.src = "../img/close_crab.png";
    }

    editorBtn.addEventListener("click", () => setEditorOpen(!editorOpen));
    editorCloseButton.addEventListener("click", () => setEditorOpen(false));
    document.addEventListener("pointermove", event => {
        const toolbarBounds = editorToolbar.getBoundingClientRect();
        const activeGrid = getActiveObjectGrid();
        const activeGridBounds = activeGrid?.getBoundingClientRect();
        const closeButtonBounds = editorCloseButton.getBoundingClientRect();
        const itemListBounds = editorToolbar.querySelector(".editor-layer-list")?.getBoundingClientRect();
        const toolbarIsHidden = editorToolbar.classList.contains("is-grid-covered-menu-hidden");
        const overItemList = !toolbarIsHidden
            && itemListBounds != null
            && event.clientX >= itemListBounds.left
            && event.clientX <= itemListBounds.right
            && event.clientY >= itemListBounds.top
            && event.clientY <= itemListBounds.bottom;
        const toolbarLeft = toolbarBounds.left + (toolbarIsHidden ? editorToolbar.offsetWidth - 76 : 0);
        const toolbarRight = toolbarLeft + editorToolbar.offsetWidth;
        const gridMetrics = getAquariumObjectGridMetrics();
        const sandGridTop = activeGridBounds && gridMetrics
            ? activeGridBounds.top + gridMetrics.offsetY
                + (gridMetrics.visualRows - aquariumObjectGridRows * gridMetrics.rowScale) * gridMetrics.cellSize
            : 0;
        const overCoveredGrid = event.pointerType === "mouse"
            && editorOpen
            && document.body.dataset.editorLayerType === "sand"
            && activeGridBounds != null
            && event.clientX >= Math.max(toolbarLeft, activeGridBounds.left)
            && event.clientX <= Math.min(toolbarRight, activeGridBounds.right)
            && event.clientY >= Math.max(toolbarBounds.top, sandGridTop)
            && event.clientY <= Math.min(toolbarBounds.bottom, activeGridBounds.bottom);
        const overCloseButton = event.clientX >= closeButtonBounds.left
            && event.clientX <= closeButtonBounds.right
            && event.clientY >= closeButtonBounds.top
            && event.clientY <= closeButtonBounds.bottom;
        editorToolbar.classList.toggle("is-grid-covered-menu-hidden", overCoveredGrid && !overCloseButton && !overItemList);
    });
    editorLayerOptions.forEach((option, index) => {
        option.addEventListener("click", () => setEditorLayer(index));
    });
    editorMoreItems.addEventListener("click", () => setEditorInventoryOpen(!editorInventoryOpen));
    editorInventoryBackdrop.addEventListener("click", () => setEditorInventoryOpen(false));
    editorInventoryTabs.addEventListener("click", event => {
        const tab = event.target instanceof Element ? event.target.closest(".store-tab") : null;
        if (!tab || !editorInventoryTabs.contains(tab)) return;

        if (!tab.classList.contains("active")) {
            playSideNavigationSound(tab.dataset.position);
        }
        setEditorInventoryCategory(tab.dataset.category);
    });
    setEditorInventoryCategory(editorInventoryCategory);
    window.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        cancelObjectDrag();
        if (editorInventoryOpen) {
            setEditorInventoryOpen(false);
            return;
        }
        if (editorOpen) setEditorOpen(false);
    });
    window.addEventListener("blur", () => editorToolbar.classList.remove("is-grid-covered-menu-hidden"));
}

if (document.body.classList.contains("aquarium-page")) {
    const aquariumMusic = document.querySelector("#aquarium-music");
    aquariumMusicPlayer = registerAudioPlayer(aquariumMusic, "music");
    const aquariumMusicIsOff = aquariumMusic.volume === 0;
    if (aquariumMusicIsOff) aquariumMusic.volume = 0.2;
    const recordScratchSound = registerAudioPlayer(new Audio(`${soundPathPrefix}recordScratch.wav`), "sfx");
    const aquariumCompletionDialog = document.querySelector("#aquariumCompletionDialog");
    const aquariumCompletionContinue = document.querySelector("#aquariumCompletionContinue");
    const aquariumCompletionNewAquarium = document.querySelector("#aquariumCompletionNewAquarium");
    const aquariumCompletionMusic = registerAudioPlayer(new Audio(`${musicPathPrefix}Completed.mp3`), "music");
    const aquariumNumber = Number(document.body.dataset.aquariumNumber) || 1;
    const trackNumber = ((aquariumNumber - 1) % 5) + 1;
    const aquariumTracks = aquariumMusicIsOff
        ? [getAquariumMusicTrack("aquatic")]
        : [
            getAquariumMusicTrack(`aquarium-${trackNumber}`),
            getAquariumMusicTrack("aquatic")
        ];
    let currentAquariumTrackIndex = 0;
    let manuallySelectedTrack = false;
    let recordScratchSequence = 0;
    let recordPlayerTrackSelected = false;
    let aquariumCompletionActive = false;
    let aquariumCompletionSequence = 0;
    let aquariumCompletionOpenTransition = Promise.resolve();
    let aquariumTrackBeforeCompletion = null;
    let aquariumCompletionNavigating = false;
    aquariumMusic.loop = aquariumMusicIsOff;
    aquariumCompletionMusic.preload = "auto";

    if (!aquariumCompletionDialog || !aquariumCompletionContinue || !aquariumCompletionNewAquarium) {
        throw new Error("Cannot show aquarium completion because its dialog is missing.");
    }

    function stopAquariumMusic() {
        document.removeEventListener("pointerdown", resumeAquariumMusic);
        document.removeEventListener("keydown", resumeAquariumMusic);
        aquariumMusic.pause();
    }

    function playRecordScratch() {
        recordScratchSound.pause();
        recordScratchSound.currentTime = 0;

        return new Promise((resolve, reject) => {
            const cleanup = () => {
                recordScratchSound.removeEventListener("ended", handleEnded);
                recordScratchSound.removeEventListener("error", handleError);
            };
            const handleEnded = () => {
                cleanup();
                resolve();
            };
            const handleError = () => {
                cleanup();
                reject(new Error("Unable to load the record scratch sound."));
            };

            recordScratchSound.addEventListener("ended", handleEnded, { once: true });
            recordScratchSound.addEventListener("error", handleError, { once: true });
            recordScratchSound.play().catch(error => {
                cleanup();
                reject(error);
            });
        });
    }

    function playAquariumTrack(track) {
        const trackToPlay = aquariumMusicIsOff ? getAquariumMusicTrack("aquatic") : track;
        if (!trackToPlay) {
            throw new Error("Cannot play the selected aquarium music track because it is unavailable.");
        }

        currentAquariumMusicTrackId = trackToPlay.id;
        aquariumMusic.src = `${musicPathPrefix}${trackToPlay.file}`;
        aquariumMusic.load();
        aquariumMusic.play().catch(error => {
            if (error.name === "NotAllowedError") {
                document.addEventListener("pointerdown", resumeAquariumMusic, { once: true });
                document.addEventListener("keydown", resumeAquariumMusic, { once: true });
                return;
            }
            console.error(`Unable to play Aquarium music track "${trackToPlay.file}".`, error);
        });
        updateAquariumMusicTrackList();
    }

    activateAquariumRecordPlayer = () => {
        recordPlayerTrackSelected = false;
        recordScratchSequence++;
        stopAquariumMusic();
        void playRecordScratch().catch(error => {
            console.error("Unable to play the record scratch sound.", error);
        });
    };

    selectAquariumMusicTrack = trackId => {
        const track = getAquariumMusicTrack(trackId);
        if (!track) {
            throw new Error(`Cannot play unknown aquarium music track "${trackId}".`);
        }
        recordPlayerTrackSelected = true;
        manuallySelectedTrack = true;
        aquariumMusic.loop = true;
        const sequence = ++recordScratchSequence;
        stopAquariumMusic();
        void playRecordScratch().then(() => {
            if (sequence === recordScratchSequence) {
                playAquariumTrack(track);
            }
        }).catch(error => {
            console.error(`Unable to play record scratch before Aquarium music track "${track.file}".`, error);
        });
    };

    resumeAquariumMusicAfterRecordPlayer = () => {
        if (recordPlayerTrackSelected) return;
        resumeAquariumMusic();
    };

    function resumeAquariumMusic() {
        document.removeEventListener("pointerdown", resumeAquariumMusic);
        document.removeEventListener("keydown", resumeAquariumMusic);
        aquariumMusic.play().catch(error => {
            if (error.name !== "NotAllowedError") {
                console.error("Unable to resume Aquarium music.", error);
            }
        });
    }

    showAquariumCompletionPopup = () => {
        if (aquariumCompletionDialog.open) return;

        const sequence = ++aquariumCompletionSequence;
        const trackBeforeCompletion = {
            trackId: currentAquariumMusicTrackId,
            currentTime: aquariumMusic.currentTime,
            loop: aquariumMusic.loop
        };
        aquariumTrackBeforeCompletion = trackBeforeCompletion;
        aquariumCompletionActive = true;
        aquariumCompletionDialog.showModal();
        void aquariumCompletionDialog.offsetWidth;
        aquariumCompletionDialog.classList.add("is-visible");
        aquariumCompletionContinue.focus();

        aquariumCompletionOpenTransition = (async () => {
            await fadeOutAquariumMusic(500);
            trackBeforeCompletion.currentTime = aquariumMusic.currentTime;
            if (sequence !== aquariumCompletionSequence || !aquariumCompletionDialog.open) return;

            aquariumCompletionMusic.currentTime = 0;
            await aquariumCompletionMusic.play();
        })().catch(error => {
            console.error("Unable to play the aquarium completion music.", error);
        });
    };

    aquariumCompletionContinue.addEventListener("click", () => aquariumCompletionDialog.close());
    aquariumCompletionNewAquarium.addEventListener("click", () => {
        if (!(taskMenuLink instanceof HTMLAnchorElement)) {
            console.error("Cannot open the aquarium list because its Task Menu link is missing.");
            return;
        }

        const destination = new URL(taskMenuLink.href);
        destination.searchParams.set("openAquariumList", "true");
        destination.searchParams.set("startNewAquarium", "true");
        taskMenuLink.href = destination.href;
        aquariumCompletionNavigating = true;
        aquariumCompletionDialog.close();
        taskMenuLink.click();
    });
    aquariumCompletionDialog.addEventListener("click", event => {
        if (event.target === aquariumCompletionDialog) {
            aquariumCompletionDialog.close();
        }
    });
    aquariumCompletionDialog.addEventListener("close", () => {
        aquariumCompletionDialog.classList.remove("is-visible");
        const sequence = ++aquariumCompletionSequence;
        const trackBeforeCompletion = aquariumTrackBeforeCompletion;
        aquariumTrackBeforeCompletion = null;
        const openingTransition = aquariumCompletionOpenTransition;

        void (async () => {
            await openingTransition;
            if (sequence !== aquariumCompletionSequence) return;

            await fadeOutAudioPlayer(aquariumCompletionMusic, 900);
            if (sequence !== aquariumCompletionSequence) return;

            aquariumCompletionActive = false;
            if (aquariumCompletionNavigating) return;
            if (!trackBeforeCompletion) return;
            if (!getAquariumMusicTrack(trackBeforeCompletion.trackId)) {
                throw new Error("Cannot resume Aquarium music because the previous track is unavailable.");
            }

            aquariumMusic.loop = trackBeforeCompletion.loop;
            aquariumMusic.currentTime = trackBeforeCompletion.currentTime;
            aquariumMusic.play().catch(error => {
                if (error.name === "NotAllowedError") {
                    document.addEventListener("pointerdown", resumeAquariumMusic, { once: true });
                    document.addEventListener("keydown", resumeAquariumMusic, { once: true });
                    return;
                }
                console.error("Unable to resume Aquarium music after completion.", error);
            });
        })().catch(error => {
            console.error("Unable to restore Aquarium music after completion.", error);
        });
    });

    aquariumMusic.addEventListener("ended", () => {
        if (manuallySelectedTrack || aquariumCompletionActive) return;
        currentAquariumTrackIndex = (currentAquariumTrackIndex + 1) % aquariumTracks.length;
        playAquariumTrack(aquariumTracks[currentAquariumTrackIndex]);
    });
    aquariumMusic.addEventListener("error", () => {
        const track = getAquariumMusicTrack(currentAquariumMusicTrackId);
        console.error(`Unable to load Aquarium music track "${track?.file ?? currentAquariumMusicTrackId}".`);
    });
    playAquariumTrack(aquariumTracks[currentAquariumTrackIndex]);
}

function randomRange(min, max) {
    return Math.random() * (max - min) + min;
}

function getResponsiveFishWidth(baseWidth) {
    const widthVw = Number(((baseWidth / 1920) * 100).toFixed(4));
    const heightVh = Number(((baseWidth / 1080) * 100).toFixed(4));
    const minimumWidth = Math.round(baseWidth * 0.24);
    return `max(min(${widthVw}vw, ${heightVh}vh), ${minimumWidth}px)`;
}

function startAquariumAnimation() {
    if (aquariumAnimationRunning || !fishList.some(fish => fish.moving)) return;

    aquariumAnimationRunning = true;
    requestAnimationFrame(animate);
}

function appendAquariumFish(f, x, y, startMoving = false) {
    const fishContainer = document.querySelector("#fishContainer");
    if (!fishContainer) {
        throw new Error("Cannot add a fish because the aquarium fish container is missing.");
    }

    const item = document.createElement("div");
    item.classList.add("aquariumFish", "aquariumGrabbable");
    item.tabIndex = 0;
    item.setAttribute("value", f.userFishId);
    item.setAttribute("value2", f.fishId);
    if (document.body.dataset.aquariumNumber === "5") {
        const helmetSettings = aquariumFiveHelmetSettingsBySpecies[f.species] ?? aquariumFiveHelmetDefaults;
        item.style.setProperty("--helmet-x", `${helmetSettings.x}%`);
        item.style.setProperty("--helmet-y", `${helmetSettings.y}%`);
        item.style.setProperty("--helmet-scale", helmetSettings.scale);
    }

    const img = document.createElement("img");
    img.draggable = false;
    img.alt = f.species;

    let fish;
    let revealFish;
    const imageLoaded = new Promise(resolve => {
        let revealed = false;
        revealFish = () => {
            if (revealed) return;
            revealed = true;
            if (fish?.freezeVisualWhenLoaded) freezeAquariumFishVisual(fish);
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    item.classList.add("is-loaded");
                    resolve();
                });
            });
        };
        img.addEventListener("load", revealFish, { once: true });
        img.addEventListener("error", () => {
            console.error(`Could not load fish image: ${f.sprite}`);
            revealFish();
        }, { once: true });
    });

    var speed = randomRange(60, 90);

    let size = "medium";

    switch (f.species) {
        case "Clownfish":
            size = "tiny";
            break;
        case "Australian Prowfish":
        case "Jewelfish":
        case "Beardfish":
        case "Boxfish":
            size = "small";
            break;
        
        case "Brook Trout":
        case "Northern Searobin":
        case "Starry Flounder":
        case "Pink Salmon":
            size = "medium";
            break;

        case "Pelican Eel":
        case "Paddlefish":
        case "Butterfly Ray":
        case "Yellowtail Amberjack":
        case "Gombessa":
            size = "large";
            break;
        default:
            size = "medium";
            break;
    }

    switch (size) {
        case "tiny":
            img.style.width = getResponsiveFishWidth(120);
            speed = randomRange(150, 200);
            break;
        case "small":
            img.style.width = getResponsiveFishWidth(150);
            speed = randomRange(70, 100);
            break;

        case "medium":
            img.style.width = getResponsiveFishWidth(250);
            speed = randomRange(40, 70);
            break;

        case "large":
            img.style.width = getResponsiveFishWidth(300);
            speed = randomRange(20, 40);
            break;
    }

    img.style.height = "auto";

    item.style.position = "absolute";
    item.style.left = `${x}px`;
    item.style.top = `${y}px`;
    item.style.zIndex = "1";
    item.appendChild(img);
    fishContainer.appendChild(item);
    img.src = f.sprite;
    if (img.complete) {
        if (img.naturalWidth > 0) {
            revealFish();
        } else {
            img.dispatchEvent(new Event("error"));
        }
    }

    const swimBounds = getFishSwimBounds(fishContainer, item);
    fish = {
        element: item,
        userFishId: Number(f.userFishId),
        sprite: f.sprite,
        species: f.species,
        description: f.description ?? "",
        height: f.height ?? 0,
        width: f.width ?? 0,
        funFacts: f.funFacts ?? [],
        acquiredAt: f.acquiredAt ?? null,
        isFirstPlaced: f.isFirstPlaced ?? false,
        visual: img,
        frozenVisual: null,
        imageStyle: img.getAttribute("style") ?? "",
        freezeVisualWhenLoaded: false,
        x,
        y,
        rotation: null,
        targetX: randomRange(0, swimBounds.maxX),
        targetY: randomRange(0, swimBounds.maxY),
        speed: speed,
        cruiseSpeed: speed,
        facingX: null,
        facingY: null,
        foodTarget: null,
        feedingBoostMultiplier: 1,
        pauseUntil: 0,
        heartTimeoutId: 0,
        tapSpeedBoosted: false,
        nextBubbleAt: 0,
        moving: startMoving
    };
    fishList.push(fish);
    if (startMoving) {
        startAquariumAnimation();
    }

    return { fish, imageLoaded };
}

function freezeAquariumFishVisual(fish) {
    const image = fish.visual;
    if (!image?.isConnected) return;
    if (!image.complete || image.naturalWidth === 0) {
        fish.freezeVisualWhenLoaded = true;
        return;
    }

    const frozenFrame = document.createElement("canvas");
    frozenFrame.width = image.naturalWidth;
    frozenFrame.height = image.naturalHeight;
    frozenFrame.style.width = image.style.width || "125px";
    frozenFrame.style.height = "auto";
    const context = frozenFrame.getContext("2d");
    if (!context) {
        throw new Error("Cannot freeze an aquarium fish because canvas rendering is unavailable.");
    }
    context.drawImage(image, 0, 0);
    image.replaceWith(frozenFrame);
    fish.frozenVisual = frozenFrame;
    fish.freezeVisualWhenLoaded = false;
}

function restoreAquariumFishVisual(fish) {
    if (!fish.frozenVisual?.isConnected) return;

    const image = document.createElement("img");
    image.draggable = false;
    image.alt = fish.visual.alt;
    image.setAttribute("style", fish.imageStyle);
    image.addEventListener("error", () => {
        console.error(`Could not reload fish image: ${fish.sprite}`);
    }, { once: true });
    image.src = fish.sprite;
    fish.frozenVisual.replaceWith(image);
    fish.visual = image;
    fish.frozenVisual = null;
}

async function renderAquariumFish() {
    console.log("Rendering Fish");
    const fishContainer = document.querySelector("#fishContainer");
    if (!fishContainer) return;

    const fishLoadingIndicator = document.querySelector("#fishLoadingIndicator");
    if (fishLoadingIndicator) {
        fishLoadingIndicator.hidden = false;
    }

    try {
        const aquariumId = Number(document.body.dataset.aquariumId) || 1;
        const res = await fetch(
            `/Aquarium/GetAllAquariumFish?aquariumId=${aquariumId}`
        );

        if (!res.ok) {
            throw new Error(`Failed to load fish: ${res.status}`);
        }

        const fish = await res.json();
        fishContainer.replaceChildren();
        fishList = [];
        const renderedFish = fish.map(f => appendAquariumFish(
            f,
            Number(f.xCord) || 0,
            Number(f.yCord) || 0
        ));

        await Promise.all(renderedFish.map(({ imageLoaded }) => imageLoaded));

        renderedFish.forEach(({ fish: rendered }) => {
            const swimBounds = getFishSwimBounds(fishContainer, rendered.element);
            rendered.targetX = randomRange(0, swimBounds.maxX);
            rendered.targetY = randomRange(0, swimBounds.maxY);
            rendered.moving = !document.body.classList.contains("editor-mode");
            if (!rendered.moving) freezeAquariumFishVisual(rendered);
        });

        startAquariumAnimation();
    } catch (error) {
        console.warn("Could not render aquarium fish:", error);
    } finally {
        if (fishLoadingIndicator) {
            fishLoadingIndicator.hidden = true;
        }
    }
}

const sand2 = document.querySelector("#sand2");

function getFishSwimBounds(fishContainer, fishElement) {
    const fishWidth = fishElement.offsetWidth;
    const fishHeight = fishElement.offsetHeight;
    const maxX = Math.max(0, fishContainer.clientWidth - fishWidth);
    const sandTop = sand2.offsetTop - fishContainer.offsetTop + 100;
    const maxY = Math.max(0, Math.min(
        fishContainer.clientHeight - fishHeight,
        sandTop - fishHeight
    ));

    return { maxX, maxY };
}

aquariumFishReady = renderAquariumFish();

async function renderAquariumObjects() {
    const aquariumId = Number(document.body.dataset.aquariumId) || 1;
    const grids = [...document.querySelectorAll(".sand-object-grid")];
    if (grids.length !== 6) {
        throw new Error("Aquarium object grids are missing.");
    }
    updateAquariumObjectGridSizing();

    const response = await fetch(`/Aquarium/GetAquariumObjects?aquariumId=${aquariumId}`);
    if (!response.ok) {
        throw new Error(`Failed to load aquarium objects: ${response.status}`);
    }

    const objects = await response.json();
    grids.forEach(grid => {
        grid.replaceChildren();
        grid.classList.remove("is-record-player-layer");
    });
    objects.forEach(object => {
        const dimensions = parseItemGridSpace(object.gridSpace);
        const layer = grids.find(candidate => Number(candidate.dataset.sandLayer) === Number(object.sandLayer));
        if (!dimensions || !layer) {
            console.error("Could not display a placed aquarium object with invalid grid data.", object);
            return;
        }

        const placedObject = createAquariumObjectElement(object, dimensions);
        layer.appendChild(placedObject);
        if (placedObject.classList.contains("is-record-player")) {
            layer.classList.add("is-record-player-layer");
        }
    });
}

function createSandCastleArt(image) {
    const art = document.createElement("span");
    art.className = "sand-castle-art";
    art.appendChild(image);

    const multiplyTint = document.createElement("span");
    multiplyTint.className = "sand-castle-multiply-tint";
    art.appendChild(multiplyTint);
    return art;
}

function createAquariumObjectElement(object, dimensions = parseItemGridSpace(object.gridSpace)) {
    if (!dimensions) throw new Error(`Invalid grid size for aquarium object ${object.itemId}.`);

    const placedObject = document.createElement("button");
    placedObject.type = "button";
    placedObject.className = "aquarium-object";
    placedObject.classList.toggle("is-anchor", /\banchor\b/i.test(object.name));
    placedObject.classList.toggle("is-sand-castle", isSandCastle(object.name));
    placedObject.classList.toggle("is-diver", isLittleScubaDiver(object.name));
    placedObject.classList.toggle("is-record-player", isAquariumRecordPlayer(object.name, object.sprite));
    if (placedObject.classList.contains("is-sand-castle")) {
        placedObject.style.setProperty("--sand-castle-sprite", `url("${object.sprite}")`);
    }
    placedObject.dataset.userItemId = String(object.userItemId);
    placedObject.dataset.itemId = object.itemId;
    placedObject.dataset.sprite = object.sprite;
    placedObject.dataset.gridSpace = object.gridSpace;
    placedObject.dataset.name = object.name;
    placedObject.dataset.isFloating = String(object.isFloating === true);
    placedObject.dataset.sandLayer = String(object.sandLayer);
    placedObject.dataset.gridX = String(object.gridX);
    placedObject.dataset.gridY = String(object.gridY);
    const layer = document.querySelector(`.sand-object-grid[data-sand-layer="${object.sandLayer}"]`);
    const gridMetrics = getAquariumObjectGridMetrics();
    if (layer && gridMetrics) {
        positionAquariumObject(placedObject, layer, gridMetrics);
    }
    placedObject.title = `Move ${object.name}`;

    const image = document.createElement("img");
    image.src = object.sprite;
    image.alt = "";
    image.draggable = false;
    const revealObject = () => {
        requestAnimationFrame(() => placedObject.classList.add("is-loaded"));
    };
    image.addEventListener("load", revealObject, { once: true });
    image.addEventListener("error", () => {
        console.error(`Could not load aquarium object image: ${object.sprite}`);
        revealObject();
    }, { once: true });
    placedObject.appendChild(
        placedObject.classList.contains("is-sand-castle") ? createSandCastleArt(image) : image
    );
    if (isLittleScubaDiver(object.name) && document.body.dataset.aquariumNumber !== "5") {
        for (let bubbleIndex = 0; bubbleIndex < 3; bubbleIndex++) {
            const bubble = document.createElement("span");
            bubble.className = `aquarium-bubble bubble-${["one", "two", "three"][bubbleIndex]} scuba-diver-bubble`;
            placedObject.appendChild(bubble);
        }
    }
    if (image.complete) {
        if (image.naturalWidth > 0) {
            revealObject();
        } else {
            image.dispatchEvent(new Event("error"));
        }
    }
    return placedObject;
}

aquariumObjectsReady = renderAquariumObjects().catch(error => {
    console.error("Could not render aquarium objects.", error);
});

function emitFishBubble(fish, direction) {
    const bubble = document.createElement("span");
    const fishWidth = fish.element.offsetWidth;
    const fishHeight = fish.element.offsetHeight;
    const size = randomRange(5, 9);
    const tailX = fish.x + fishWidth / 2 - Math.cos(direction) * fishWidth * 0.4;
    const tailY = fish.y + fishHeight / 2 - Math.sin(direction) * fishWidth * 0.4;

    bubble.className = "fish-trail-bubble";
    bubble.style.left = `${tailX - size / 2}px`;
    bubble.style.top = `${tailY - size / 2}px`;
    bubble.style.width = `${size}px`;
    bubble.style.height = `${size}px`;
    bubble.style.setProperty("--bubble-drift", `${randomRange(-12, 12)}px`);
    fish.element.parentElement.appendChild(bubble);
    window.setTimeout(() => bubble.remove(), 2200);
}

function isFishFacingPellet(fish, pellet) {
    if (fish.facingX === null || fish.facingY === null) return false;
    const dx = pellet.x - (fish.x + fish.element.offsetWidth / 2);
    const dy = pellet.y - (fish.y + fish.element.offsetHeight / 2);
    const distance = Math.hypot(dx, dy);
    if (distance < 1) return true;
    return (fish.facingX * dx + fish.facingY * dy) / distance >= .5;
}

function canFishReachPellet(fish, pellet, fishContainer) {
    const bounds = getFishSwimBounds(fishContainer, fish.element);
    const halfWidth = fish.element.offsetWidth / 2;
    const halfHeight = fish.element.offsetHeight / 2;
    return pellet.x >= halfWidth
        && pellet.x <= bounds.maxX + halfWidth
        && pellet.y >= halfHeight - 14
        && pellet.y <= bounds.maxY + halfHeight + halfHeight;
}

function emitFishLoveHearts(fish, count) {
    const fishContainer = fish.element.parentElement;
    if (!fishContainer) return;
    for (let index = 0; index < count; index++) {
        const heart = document.createElement("span");
        heart.className = "fish-love-heart";
        heart.textContent = "\u2665";
        heart.style.left = `${fish.x + fish.element.offsetWidth / 2 + (index - (count - 1) / 2) * 22}px`;
        heart.style.top = `${fish.y + fish.element.offsetHeight / 2}px`;
        fishContainer.appendChild(heart);
        window.setTimeout(() => heart.remove(), 1400);
    }
}

function eatFishPellet(fish, now) {
    const pellet = fish.foodTarget;
    if (!pellet) return;

    pellet.element.remove();
    aquariumFoodPellets = aquariumFoodPellets.filter(item => item !== pellet);
    fishList.forEach(otherFish => {
        if (otherFish.foodTarget !== pellet) return;
        otherFish.foodTarget = null;
        if (otherFish !== fish) {
            const bounds = getFishSwimBounds(otherFish.element.parentElement, otherFish.element);
            otherFish.targetX = randomRange(0, bounds.maxX);
            otherFish.targetY = randomRange(0, bounds.maxY);
        }
    });
    const pauseDuration = pellet.type === "small" ? 1800 : 3200;
    fish.pauseUntil = now + pauseDuration;
    fish.feedingBoostMultiplier = pellet.type === "small" ? 1.35 : 2.2;
    fish.speed = 0;
    fish.targetX = fish.x;
    fish.targetY = fish.y;
    const heartCount = pellet.type === "small" ? 1 : Math.floor(randomRange(1, 4));
    fish.heartTimeoutId = window.setTimeout(() => {
        fish.heartTimeoutId = 0;
        if (fish.element.isConnected) {
            emitFishLoveHearts(fish, heartCount);
        }
    }, randomRange(500, pauseDuration));
}

function animate(now) {
    const fishContainer = document.querySelector("#fishContainer");
    if (!fishContainer) return;

    const elapsedSeconds = Math.min((now - (animate.lastFrameTime ?? now)) / 1000, 0.05);
    animate.lastFrameTime = now;

    aquariumFoodPellets.forEach(pellet => {
        if (pellet.y >= pellet.restY) return;
        pellet.y = Math.min(pellet.restY, pellet.y + 110 * elapsedSeconds);
        pellet.element.style.top = `${pellet.y}px`;
    });

    fishList.forEach(fish => {
        if (!fish.moving || !fish.element.isConnected) return;
        if (fish.pauseUntil > now) return;
        const { maxX, maxY } = getFishSwimBounds(fishContainer, fish.element);
        fish.x = Math.max(0, Math.min(fish.x, maxX));
        fish.y = Math.max(0, Math.min(fish.y, maxY));
        if (fish.pauseUntil > 0) {
            fish.pauseUntil = 0;
            fish.speed = fish.cruiseSpeed * fish.feedingBoostMultiplier;
            fish.targetX = randomRange(0, maxX);
            fish.targetY = randomRange(0, maxY);
        }
        if (!fish.foodTarget && document.body.classList.contains("aquarium-feeding-mode")) {
            const pellet = aquariumFoodPellets.find(item =>
                canFishReachPellet(fish, item, fishContainer)
                    && isFishFacingPellet(fish, item));
            if (pellet) {
                fish.foodTarget = pellet;
                fish.speed = fish.cruiseSpeed * 2.5;
            }
        }
        if (fish.foodTarget) {
            fish.targetX = fish.foodTarget.x - fish.element.offsetWidth / 2;
            fish.targetY = fish.foodTarget.y - fish.element.offsetHeight / 2;
            fish.speed = fish.cruiseSpeed * 2.5;
        } else {
            fish.speed = fish.cruiseSpeed * fish.feedingBoostMultiplier;
        }
        fish.targetX = Math.max(0, Math.min(fish.targetX, maxX));
        fish.targetY = Math.max(0, Math.min(fish.targetY, maxY));

        let dx = fish.targetX - fish.x;
        let dy = fish.targetY - fish.y;

        const distance = Math.hypot(dx, dy);

        if (fish.foodTarget) {
            const dxToFood = fish.foodTarget.x - (fish.x + fish.element.offsetWidth / 2);
            const dyToFood = fish.foodTarget.y - (fish.y + fish.element.offsetHeight / 2);
            const foodDistance = Math.hypot(dxToFood, dyToFood);
            if (foodDistance <= Math.max(14, fish.element.offsetHeight / 2)) {
                eatFishPellet(fish, now);
                return;
            }
        }

        if (distance < 3) {
            if (fish.tapSpeedBoosted) {
                fish.speed = fish.cruiseSpeed;
                fish.tapSpeedBoosted = false;
            }
            fish.targetX = randomRange(0, maxX);
            fish.targetY = randomRange(0, maxY);
            return;
        }

        const step = Math.min(distance, fish.speed * elapsedSeconds);
        const tiltDriftX = aquariumTiltX * 180;
        const movementX = dx / distance * fish.speed + tiltDriftX;
        const movementY = dy / distance * fish.speed;
        const movementLength = Math.hypot(movementX, movementY);
        fish.facingX = movementLength > 0 ? movementX / movementLength : dx / distance;
        fish.facingY = movementLength > 0 ? movementY / movementLength : dy / distance;
        fish.x = Math.max(0, Math.min(maxX, fish.x + (dx / distance) * step + tiltDriftX * elapsedSeconds));
        fish.y = Math.max(0, Math.min(maxY, fish.y + (dy / distance) * step));

        fish.element.style.left = `${fish.x}px`;
        fish.element.style.top = `${fish.y}px`;

        const direction = Math.atan2(movementY, movementX) * (180 / Math.PI);
        const targetRotation = movementX > 0 ? direction : direction - 180;
        if (fish.rotation === null) {
            fish.rotation = targetRotation;
        } else {
            const rotationDelta = ((targetRotation - fish.rotation + 540) % 360) - 180;
            fish.rotation += rotationDelta * (1 - Math.exp(-1.5 * elapsedSeconds));
        }
        const flip = movementX > 0 ? -1 : 1;
        fish.element.style.transform = `rotate(${fish.rotation}deg) scaleX(${flip})`;

        if (document.body.dataset.aquariumNumber !== "5" && now >= fish.nextBubbleAt) {
            emitFishBubble(fish, direction);
            fish.nextBubbleAt = now + randomRange(500, 900);
        }

    });
    if (fishList.some(fish => fish.moving)) {
        requestAnimationFrame(animate);
    } else {
        aquariumAnimationRunning = false;
    }
}

const aquariumTapTimes = [];
let fishStartledUntil = 0;
let fishStartleMessageTimeout;
let fishStartleHideTimeout;
const aquariumGlassTapSoundFile = document.body.dataset.aquariumNumber === "5"
    ? "sonar.mp3"
    : "taptheglass.mp3";
const aquariumGlassTapSound = registerAudioPlayer(
    new Audio(`${soundPathPrefix}${aquariumGlassTapSoundFile}`),
    "sfx"
);

function showGlassTapRipple(event, fishContainer) {
    const fishContainerRect = fishContainer.getBoundingClientRect();
    const ripple = document.createElement("span");
    ripple.className = "glass-tap-ripple";
    ripple.style.left = `${event.clientX - fishContainerRect.left}px`;
    ripple.style.top = `${event.clientY - fishContainerRect.top}px`;
    fishContainer.appendChild(ripple);
    ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
    window.setTimeout(() => ripple.remove(), 700);
}

function playAquariumGlassTapSound() {
    const sound = registerAudioPlayer(aquariumGlassTapSound.cloneNode(), "sfx");
    sound.addEventListener("ended", () => audioPlayers.sfx.delete(sound), { once: true });
    sound.play().catch(error => {
        audioPlayers.sfx.delete(sound);
        console.error("Unable to play the aquarium glass tap sound.", error);
    });
}

function moveFishFromGlassTap(event, startled) {
    if (document.body.classList.contains("editor-mode")) return;

    const fishContainer = document.querySelector("#fishContainer");
    if (!fishContainer) {
        throw new Error("Cannot react to an aquarium tap because the fish container is missing.");
    }

    const fishContainerRect = fishContainer.getBoundingClientRect();
    const tapX = event.clientX - fishContainerRect.left;
    const tapY = event.clientY - fishContainerRect.top;

    fishList.forEach(fish => {
        const fishWidth = fish.element.offsetWidth;
        const fishHeight = fish.element.offsetHeight;
        const { maxX, maxY } = getFishSwimBounds(fishContainer, fish.element);

        fish.speed = fish.cruiseSpeed * (startled ? 2.5 : 2);
        fish.tapSpeedBoosted = true;

        if (!startled) {
            fish.targetX = Math.max(0, Math.min(maxX, tapX - fishWidth / 2));
            fish.targetY = Math.max(0, Math.min(maxY, tapY - fishHeight / 2));
        } else {
            let dx = fish.x + fishWidth / 2 - tapX;
            let dy = fish.y + fishHeight / 2 - tapY;
            let distance = Math.hypot(dx, dy);

            if (distance < 1) {
                const angle = randomRange(0, Math.PI * 2);
                dx = Math.cos(angle);
                dy = Math.sin(angle);
                distance = 1;
            }

            const fleeDistance = randomRange(240, 340);
            fish.targetX = Math.max(0, Math.min(maxX, fish.x + dx / distance * fleeDistance));
            fish.targetY = Math.max(0, Math.min(maxY, fish.y + dy / distance * fleeDistance));
        }

        fish.moving = true;
    });

    startAquariumAnimation();
}

function showFishStartleMessage() {
    const message = document.querySelector("#fishStartleMessage");
    if (!message) {
        throw new Error("Cannot show the fish startle message because its aquarium element is missing.");
    }

    window.clearTimeout(fishStartleMessageTimeout);
    window.clearTimeout(fishStartleHideTimeout);
    message.hidden = false;
    message.classList.remove("is-visible");
    void message.offsetWidth;
    message.classList.add("is-visible");

    fishStartleMessageTimeout = window.setTimeout(() => {
        message.classList.remove("is-visible");
        fishStartleHideTimeout = window.setTimeout(() => {
            message.hidden = true;
        }, 300);
    }, 4500);
}

const aquariumFishContainer = document.querySelector("#fishContainer");
const aquariumMenuScene = document.querySelector(".aquarium-scene");
const aquariumCameraLayers = [
    aquariumFishContainer,
    aquariumMenuScene,
    document.querySelector("#sand"),
    document.querySelector("#sand-layer"),
    document.querySelector("#sand2"),
    ...document.querySelectorAll(".sand-object-grid")
].filter(element => element instanceof HTMLElement);
const aquariumFishInfo = document.querySelector("#aquariumFishInfo");
const aquariumFishInfoBackdrop = document.querySelector("#aquariumFishInfoBackdrop");
const aquariumFishInfoClose = document.querySelector("#aquariumFishInfoClose");
const aquariumFishInfoTitle = document.querySelector("#aquariumFishInfoTitle");
const aquariumFishInfoAcquiredAt = document.querySelector("#aquariumFishInfoAcquiredAt");
const aquariumFishInfoDescription = document.querySelector("#aquariumFishInfoDescription");
const aquariumFishInfoFactsSection = document.querySelector("#aquariumFishInfoFactsSection");
const aquariumFishInfoFacts = document.querySelector("#aquariumFishInfoFacts");
const aquariumMusicNowPlaying = document.querySelector("#aquariumMusicNowPlaying");
const aquariumMusicTrackList = document.querySelector("#aquariumMusicTrackList");
let fishInfoSelection = null;
let fishInfoTransition = 0;
let fishInfoCameraFrame = 0;
let pendingFishInfoExperience = 0;
let pendingFishInfoResult = null;
let pendingFishInfoExperienceTimer = 0;

function showPendingFishInfoExperience() {
    if (pendingFishInfoExperience <= 0 || !aquariumFishInfo?.classList.contains("is-visible")) return;

    const bounds = aquariumFishInfo.getBoundingClientRect();
    window.showExperienceReward(pendingFishInfoExperience, {
        left: bounds.left + bounds.width / 2,
        top: Math.max(12, bounds.top - 48),
        abovePanel: true,
        panel: aquariumFishInfo
    });
    window.showExperienceLevelUp(pendingFishInfoResult);
    pendingFishInfoExperience = 0;
    pendingFishInfoResult = null;
}

function scheduleFishInfoExperience() {
    window.clearTimeout(pendingFishInfoExperienceTimer);
    pendingFishInfoExperienceTimer = window.setTimeout(
        showPendingFishInfoExperience,
        700
    );
}

function closeAquariumFishInfo(restoreFocus = false) {
    if (!fishInfoSelection) return;
    pendingFishInfoExperience = 0;
    pendingFishInfoResult = null;
    window.clearTimeout(pendingFishInfoExperienceTimer);

    const selection = fishInfoSelection;
    if (selection.fish.isMusicPlayer) {
        resumeAquariumMusicAfterRecordPlayer?.();
    }
    playElementsTransitionSound("out");
    const transition = ++fishInfoTransition;
    window.cancelAnimationFrame(fishInfoCameraFrame);
    fishInfoCameraFrame = 0;
    fishInfoSelection = null;
    selection.fish.element.classList.remove("is-focused-fish", "is-focused-music-player");
    aquariumFishInfo?.classList.remove("is-visible", "is-music-panel");
    if (aquariumFishInfoBackdrop) aquariumFishInfoBackdrop.classList.remove("is-visible");

    const clearCamera = () => {
        if (transition !== fishInfoTransition) return;
        aquariumCameraZoomActive = false;
        aquariumTiltBaseline = latestAquariumTiltReading ? { ...latestAquariumTiltReading } : null;
        aquariumTiltX = 0;
        document.querySelector("#aquarium")?.style.setProperty("--aquarium-roll-angle", "0deg");
        document.body.classList.remove("is-fish-focused");
        document.body.style.removeProperty("--fish-camera-scale");
        aquariumCameraLayers.forEach(layer => {
            layer.style.removeProperty("--fish-camera-layer-x");
            layer.style.removeProperty("--fish-camera-layer-y");
        });
        selection.fish.element.parentElement?.classList.remove("is-music-focus-layer");
        fishInfoCameraFrame = 0;
    };

    const startScale = Number.parseFloat(
        document.body.style.getPropertyValue("--fish-camera-scale")
    ) || 1;
    const startLayers = aquariumCameraLayers.map(layer => ({
        layer,
        x: Number.parseFloat(layer.style.getPropertyValue("--fish-camera-layer-x")) || 0,
        y: Number.parseFloat(layer.style.getPropertyValue("--fish-camera-layer-y")) || 0
    }));
    const startedAt = performance.now();
    const zoomOut = now => {
        if (transition !== fishInfoTransition) return;
        const progress = Math.min(1, (now - startedAt) / 350);
        const easedProgress = 1 - (1 - progress) ** 3;
        const currentScale = startScale + (1 - startScale) * easedProgress;
        document.body.style.setProperty("--fish-camera-scale", String(currentScale));
        startLayers.forEach(({ layer, x, y }) => {
            layer.style.setProperty("--fish-camera-layer-x", `${x * (1 - easedProgress)}px`);
            layer.style.setProperty("--fish-camera-layer-y", `${y * (1 - easedProgress)}px`);
        });

        if (progress === 1) {
            clearCamera();
            return;
        }
        fishInfoCameraFrame = window.requestAnimationFrame(zoomOut);
    };
    fishInfoCameraFrame = window.requestAnimationFrame(zoomOut);

    if (aquariumFishInfo) {
        window.setTimeout(() => {
            if (transition === fishInfoTransition) aquariumFishInfo.hidden = true;
        }, 350);
    }
    if (aquariumFishInfoBackdrop) {
        window.setTimeout(() => {
            if (transition === fishInfoTransition) aquariumFishInfoBackdrop.hidden = true;
        }, 350);
    }

    if (restoreFocus && selection.fish.element.isConnected) {
        selection.fish.element.focus({ preventScroll: true });
    }
}

async function showAquariumFishInfo(fish) {
    if (
        !aquariumFishInfo ||
        !aquariumFishInfoBackdrop ||
        !aquariumFishInfoClose ||
        document.body.classList.contains("editor-mode")
    ) {
        return;
    }
    if (fishInfoSelection?.fish === fish) return;
    const isMusicPlayer = fish.isMusicPlayer === true;
    if (Number.isInteger(fish.userFishId)) {
        const token = document.querySelector("#pelletActionToken input[name='__RequestVerificationToken']")?.value;
        if (token) {
            void fetch("/Aquarium/ViewFishInfo", {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    userFishId: String(fish.userFishId),
                    __RequestVerificationToken: token
                })
            }).then(response => {
                if (!response.ok) {
                    throw new Error(`Could not award fish information experience (${response.status}).`);
                }
                return response.json();
            }).then(result => {
                if (!Number.isSafeInteger(result.experienceAwarded) || result.experienceAwarded <= 0) return;
                pendingFishInfoExperience = result.experienceAwarded;
                pendingFishInfoResult = result;
                scheduleFishInfoExperience();
            }).catch(error => console.error("Could not award fish information experience.", error));
        }
    }

    if (
        !aquariumFishInfoTitle ||
        !aquariumFishInfoAcquiredAt ||
        !aquariumFishInfoDescription ||
        !aquariumFishInfoFactsSection ||
        !aquariumFishInfoFacts ||
        !aquariumMusicNowPlaying ||
        !aquariumMusicTrackList
    ) {
        throw new Error("Cannot show aquarium details because the information panel is incomplete.");
    }

    aquariumFishInfo.classList.toggle("is-music-panel", isMusicPlayer);
    const wasPanelHidden = aquariumFishInfo.hidden;
    aquariumFishInfo.hidden = false;
    const infoPanelWidth = aquariumFishInfo.getBoundingClientRect().width;
    aquariumFishInfo.hidden = wasPanelHidden;
    const infoPanelRight = Math.max(16, Math.min(window.innerWidth * 0.03, 48));
    const focusWidth = Math.max(
        fish.element.offsetWidth,
        window.innerWidth - infoPanelWidth - infoPanelRight - 32
    );

    fishInfoSelection = {
        fish,
        focusWidth,
        startedAt: performance.now()
    };
    if (!isMusicPlayer) {
        playElementsTransitionSound("in");
    }
    fish.element.classList.add(isMusicPlayer ? "is-focused-music-player" : "is-focused-fish");
    if (isMusicPlayer) {
        fish.element.parentElement?.classList.add("is-music-focus-layer");
    }
    document.body.classList.add("is-fish-focused");
    aquariumCameraZoomActive = true;
    aquariumTiltBaseline = latestAquariumTiltReading ? { ...latestAquariumTiltReading } : null;
    aquariumTiltX = 0;
    document.querySelector("#aquarium")?.style.setProperty("--aquarium-roll-angle", "0deg");

    aquariumFishInfoBackdrop.hidden = false;
    void aquariumFishInfoBackdrop.offsetWidth;
    aquariumFishInfoBackdrop.classList.add("is-visible");
    aquariumFishInfo.hidden = true;

    aquariumFishInfoTitle.textContent = isMusicPlayer ? "Record Player" : fish.species;
    aquariumMusicNowPlaying.hidden = !isMusicPlayer;
    aquariumMusicTrackList.hidden = !isMusicPlayer;
    aquariumFishInfoAcquiredAt.hidden = isMusicPlayer;
    if (isMusicPlayer) {
        aquariumFishInfoDescription.textContent = "Choose a track to play in your aquarium.";
        aquariumFishInfoFacts.replaceChildren();
        aquariumFishInfoFactsSection.hidden = true;
        renderAquariumMusicTrackList();
    } else {
        const acquiredDate = fish.acquiredAt ? new Date(fish.acquiredAt) : null;
        const acquiredDateLabel = acquiredDate && Number.isFinite(acquiredDate.getTime())
            ? acquiredDate.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
            : "Acquisition date unavailable";
        aquariumFishInfoAcquiredAt.textContent = fish.isFirstPlaced
            ? `First fish · ${acquiredDateLabel}`
            : acquiredDateLabel;
        aquariumFishInfoDescription.textContent = fish.description || "No description is available for this fish.";

        aquariumFishInfoFacts.replaceChildren();
        const facts = Array.isArray(fish.funFacts)
            ? fish.funFacts.map(fact => typeof fact === "string" ? fact : fact?.fact).filter(Boolean)
            : [];
        const availableFacts = facts.slice(0, 3);
        aquariumFishInfoFactsSection.hidden = availableFacts.length === 0;
        if (availableFacts.length > 0) {
            const fact = availableFacts[Math.floor(Math.random() * availableFacts.length)];
            const listItem = document.createElement("li");
            listItem.textContent = fact;
            aquariumFishInfoFacts.appendChild(listItem);
        }
    }

    const transition = ++fishInfoTransition;
    const updateCamera = now => {
        if (transition !== fishInfoTransition || fishInfoSelection?.fish !== fish) return;
        if (!fish.element.isConnected) {
            closeAquariumFishInfo();
            return;
        }

        const viewportWidth = aquariumFishContainer?.clientWidth ?? window.innerWidth;
        const viewportHeight = aquariumFishContainer?.clientHeight ?? window.innerHeight;
        const fishWidth = fish.element.offsetWidth;
        const fishHeight = fish.element.offsetHeight;
        const scale = Math.min(3.2, focusWidth / fishWidth, viewportHeight * 0.62 / fishHeight);
        const zoomProgress = Math.min(1, (now - fishInfoSelection.startedAt) / 500);
        const easedProgress = 1 - (1 - zoomProgress) ** 3;
        const currentScale = 1 + (scale - 1) * easedProgress;
        const fishCenterX = fish.x + fishWidth / 2;
        const fishCenterY = fish.y + fishHeight / 2;
        const translateX = focusWidth / 2 - fishCenterX * currentScale;
        const translateY = viewportHeight / 2 - fishCenterY * currentScale;
        const sceneOffsetX = aquariumMenuScene?.offsetLeft ?? 0;
        const sceneOffsetY = aquariumMenuScene?.offsetTop ?? 0;
        const sceneWidth = aquariumMenuScene?.offsetWidth ?? viewportWidth;
        const sceneHeight = aquariumMenuScene?.offsetHeight ?? viewportHeight;
        const minTranslateX = viewportWidth - currentScale * sceneWidth
            - (currentScale - 1) * sceneOffsetX;
        const minTranslateY = viewportHeight - currentScale * sceneHeight
            - (currentScale - 1) * sceneOffsetY;
        const maxTranslateX = -(currentScale - 1) * sceneOffsetX;
        const maxTranslateY = -(currentScale - 1) * sceneOffsetY;
        const currentTranslateX = Math.max(
            minTranslateX,
            Math.min(maxTranslateX, translateX * easedProgress)
        );
        const currentTranslateY = Math.max(
            minTranslateY,
            Math.min(maxTranslateY, translateY * easedProgress)
        );

        document.body.style.setProperty("--fish-camera-scale", String(currentScale));
        aquariumCameraLayers.forEach(layer => {
            const layerTranslateX = currentTranslateX + (currentScale - 1) * layer.offsetLeft;
            const layerTranslateY = currentTranslateY + (currentScale - 1) * layer.offsetTop;
            layer.style.setProperty("--fish-camera-layer-x", `${layerTranslateX}px`);
            layer.style.setProperty("--fish-camera-layer-y", `${layerTranslateY}px`);
        });

        if (zoomProgress === 1 && aquariumFishInfo.hidden) {
            aquariumFishInfo.hidden = false;
            void aquariumFishInfo.offsetWidth;
            aquariumFishInfo.classList.add("is-visible");
            aquariumFishInfoClose.focus();
            scheduleFishInfoExperience();
        }

        fishInfoCameraFrame = window.requestAnimationFrame(updateCamera);
    };
    fishInfoCameraFrame = window.requestAnimationFrame(updateCamera);
}

const aquariumRootForMusic = document.querySelector("#aquarium");
aquariumRootForMusic?.addEventListener("click", event => {
    if (document.body.classList.contains("editor-mode") || !aquariumFishContainer) return;

    const target = event.target instanceof Element
        ? event.target.closest(".aquarium-object.is-record-player")
        : null;
    if (!(target instanceof HTMLButtonElement)) return;
    if (!activateAquariumRecordPlayer) {
        console.error("The aquarium record player audio is not available.");
        return;
    }

    const targetBounds = target.getBoundingClientRect();
    const containerBounds = aquariumFishContainer.getBoundingClientRect();
    activateAquariumRecordPlayer();
    const player = {
        element: target,
        x: targetBounds.left - containerBounds.left,
        y: targetBounds.top - containerBounds.top,
        isMusicPlayer: true
    };
    void showAquariumFishInfo(player).catch(error => {
        console.error("Could not open the aquarium record player.", error);
    });
});

if (aquariumFishContainer) {
    aquariumFishContainer.addEventListener("click", event => {
        if (event.defaultPrevented || event.button !== 0 || document.body.classList.contains("editor-mode")) {
            return;
        }

        const target = event.target instanceof Element ? event.target : null;
        const clickedFish = target?.closest(".aquariumGrabbable");
        if (clickedFish && aquariumFishContainer.contains(clickedFish)) {
            const fish = fishList.find(item => item.element === clickedFish);
            if (fish) {
                void showAquariumFishInfo(fish).catch(error => {
                    console.error("Could not show fish details.", error);
                });
            }
            return;
        }
        if (event.detail === 0 || target !== aquariumFishContainer) return;

        showGlassTapRipple(event, aquariumFishContainer);
        window.triggerHapticFeedback("glass");
        playAquariumGlassTapSound();
        if (fishList.length === 0) return;

        const now = performance.now();
        if (now < fishStartledUntil) return;

        const tapWindow = 1000;
        while (aquariumTapTimes.length > 0 && now - aquariumTapTimes[0] > tapWindow) {
            aquariumTapTimes.shift();
        }
        aquariumTapTimes.push(now);

        if (aquariumTapTimes.length > 3) {
            aquariumTapTimes.length = 0;
            fishStartledUntil = now + 30000;
            moveFishFromGlassTap(event, true);
            showFishStartleMessage();
            return;
        }

        if (aquariumTapTimes.length >= 2) {
            moveFishFromGlassTap(event, false);
        }
    });
    aquariumFishContainer.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (document.body.classList.contains("aquarium-feeding-mode")) {
            event.preventDefault();
            return;
        }
        const target = event.target instanceof Element ? event.target.closest(".aquariumGrabbable") : null;
        const fish = target && fishList.find(item => item.element === target);
        if (!fish || document.body.classList.contains("editor-mode")) return;
        event.preventDefault();
        void showAquariumFishInfo(fish).catch(error => {
            console.error("Could not show fish details.", error);
        });
    });
}

const aquariumRoot = document.querySelector("#aquarium");
let aquariumTiltResetHold = null;
let suppressTiltResetClick = false;
let suppressTiltResetClickTimeout;

function cancelAquariumTiltResetHold() {
    if (!aquariumTiltResetHold) return;
    window.clearTimeout(aquariumTiltResetHold.timeout);
    aquariumTiltResetHold = null;
}

document.addEventListener("pointerdown", event => {
    const target = event.target instanceof Element ? event.target : null;
    if (
        !aquariumRoot?.contains(target) ||
        event.button !== 0 ||
        event.isPrimary === false ||
        document.body.classList.contains("editor-mode") ||
        document.body.classList.contains("aquarium-feeding-mode") ||
        aquariumCameraZoomActive ||
        target?.closest("button, a, input, select, textarea, [contenteditable='true'], .aquariumGrabbable, .aquarium-object, .aquarium-fish-info, .aquarium-completion-dialog, .tank-store-panel, .feeding-controls, .editor-toolbar, .editor-layer-menu")
    ) {
        return;
    }

    cancelAquariumTiltResetHold();
    const hold = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        didReset: false,
        timeout: 0
    };
    aquariumTiltResetHold = hold;
    hold.timeout = window.setTimeout(() => {
        if (
            aquariumTiltResetHold === hold &&
            latestAquariumTiltReading &&
            !aquariumCameraZoomActive &&
            !document.body.classList.contains("editor-mode") &&
            !document.body.classList.contains("aquarium-feeding-mode")
        ) {
            aquariumTiltBaseline = { ...latestAquariumTiltReading };
            aquariumTiltX = 0;
            document.querySelector("#aquarium")?.style.setProperty("--aquarium-roll-angle", "0deg");
            hold.didReset = true;
            playAquariumGlassTapSound();
        }
    }, 600);
}, true);

document.addEventListener("pointermove", event => {
    if (!aquariumTiltResetHold || event.pointerId !== aquariumTiltResetHold.pointerId) return;
    if (Math.hypot(
        event.clientX - aquariumTiltResetHold.startX,
        event.clientY - aquariumTiltResetHold.startY
    ) > 12) {
        cancelAquariumTiltResetHold();
    }
}, true);

document.addEventListener("pointerup", event => {
    if (!aquariumTiltResetHold || event.pointerId !== aquariumTiltResetHold.pointerId) return;
    const didReset = aquariumTiltResetHold.didReset;
    cancelAquariumTiltResetHold();
    if (!didReset) return;

    suppressTiltResetClick = true;
    window.clearTimeout(suppressTiltResetClickTimeout);
    suppressTiltResetClickTimeout = window.setTimeout(() => {
        suppressTiltResetClick = false;
    }, 750);
}, true);

document.addEventListener("pointercancel", event => {
    if (aquariumTiltResetHold?.pointerId === event.pointerId) {
        cancelAquariumTiltResetHold();
    }
}, true);
document.addEventListener("click", event => {
    const target = event.target instanceof Node ? event.target : null;
    if (!suppressTiltResetClick || !target || !aquariumRoot?.contains(target)) return;
    suppressTiltResetClick = false;
    window.clearTimeout(suppressTiltResetClickTimeout);
    event.preventDefault();
    event.stopImmediatePropagation();
}, true);

document.body.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest("button") : null;
    if (!(target instanceof HTMLButtonElement) || target.disabled) return;
    window.triggerHapticFeedback("menu");
}, true);

aquariumRoot?.addEventListener("click", event => {
    if (!document.body.classList.contains("aquarium-feeding-mode")
        || event.button !== 0
        || event.detail === 0) {
        return;
    }

    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("#feedingControls, #aquariumHideExit, #aquariumFishInfo, .tank-store-panel")) {
        return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    if (heldFeedingPelletType && dropFeedingPellet) {
        void dropFeedingPellet(event).catch(error => {
            console.error("Could not drop a fish pellet.", error);
            const status = document.querySelector("#feedingStatus");
            if (status) status.textContent = error instanceof Error ? error.message : "Could not drop pellet.";
        });
    }
}, true);

aquariumFishInfoClose?.addEventListener("click", () => closeAquariumFishInfo(true));
aquariumFishInfoBackdrop?.addEventListener("click", () => closeAquariumFishInfo(true));
window.addEventListener("keydown", event => {
    if (event.key === "Escape" && fishInfoSelection) {
        closeAquariumFishInfo(true);
    }
});

// ----- Drag and Drop Logic
let offSetX = 0;
let offSetY = 0;

// Drag and Drop Logic
let selectedFish = null; // Dragged Ghost
let dragSource = null;   // Original Fish
let fishPlacementInProgress = false;
let inventorySelectionPending = false;
let inventoryFishLimitTimeout;
let inventoryFishLimitHideTimeout;

async function persistFishReturnToInventory(fish, aquariumId) {
    try {
        const res = await fetch(`/Aquarium/RemoveFishFromAquarium`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                userFishId: Number(fish.element.getAttribute("value")),
                fishId: fish.element.getAttribute("value2"),
                aquariumId: Number(aquariumId),
                x: Math.round(fish.x),
                y: Math.round(fish.y)
            })
        });
        if (!res.ok) {
            throw new Error(`Failed to return fish to inventory: ${res.status}`);
        }

        await renderInventoryFish();
    } catch (error) {
        fish.element.parentElement?.appendChild(fish.element);
        fishList.push(fish);
        fish.moving = false;
        console.error("Could not return fish to inventory.", error);
    }
}

function persistAquariumFishPosition(fish, aquariumId, previousPosition) {
    void (async () => {
        try {
            const response = await fetch("/Aquarium/MoveAquariumFish", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    userFishId: Number(fish.element.getAttribute("value")),
                    aquariumId: Number(aquariumId),
                    x: Math.round(fish.x),
                    y: Math.round(fish.y)
                })
            });
            if (!response.ok) {
                throw new Error((await response.text()) || `Could not move fish (${response.status}).`);
            }
        } catch (error) {
            fish.x = previousPosition.x;
            fish.y = previousPosition.y;
            fish.targetX = previousPosition.x;
            fish.targetY = previousPosition.y;
            fish.element.style.left = `${previousPosition.x}px`;
            fish.element.style.top = `${previousPosition.y}px`;
            console.error("Could not save the moved aquarium fish position.", error);
            showObjectPlacementNotice(error instanceof Error ? error.message : "Could not move fish.");
        }
    })();
}

function finishAquariumFishDrag() {
    if (dragSource?.classList.contains("aquariumGrabbable")) {
        dragSource.classList.remove("is-dragging");
        const fish = fishList.find(item => item.element === dragSource);
        if (fish && !document.body.classList.contains("editor-mode")) fish.moving = true;
    }

    selectedFish?.remove();
    selectedFish = null;
    dragSource = null;
    editorToolbar?.classList.remove("is-fish-drop-target");
}

function hideInventoryFishLimitMessage() {
    const message = document.querySelector("#inventoryFishLimitMessage");
    if (!message || message.hidden) return;

    window.clearTimeout(inventoryFishLimitTimeout);
    message.classList.remove("is-visible");
    window.clearTimeout(inventoryFishLimitHideTimeout);
    inventoryFishLimitHideTimeout = window.setTimeout(() => {
        message.hidden = true;
    }, 250);
}

function showInventoryFishLimitMessage() {
    const aquarium = document.querySelector("#aquarium");
    const message = document.querySelector("#inventoryFishLimitMessage");
    const panel = document.querySelector("#editorInventoryPanel");
    if (!aquarium || !message || !panel) {
        throw new Error("Cannot show the fish limit message because aquarium inventory elements are missing.");
    }

    const aquariumRect = aquarium.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    message.style.left = `${panelRect.left - aquariumRect.left}px`;
    message.style.top = `${panelRect.bottom - aquariumRect.top + 8}px`;
    message.style.width = `${panelRect.width}px`;
    window.clearTimeout(inventoryFishLimitHideTimeout);
    message.hidden = false;
    void message.offsetWidth;
    message.classList.add("is-visible");

    window.clearTimeout(inventoryFishLimitTimeout);
    inventoryFishLimitTimeout = window.setTimeout(() => {
        hideInventoryFishLimitMessage();
    }, 5000);
}

async function placeSelectedInventoryFish(event) {
    if (!selectedFish || !dragSource?.classList.contains("inventoryGrabbable") || fishPlacementInProgress) {
        return;
    }

    const fishContainer = document.querySelector("#fishContainer");
    const fishContainerRect = fishContainer?.getBoundingClientRect();
    if (!fishContainer || !fishContainerRect) {
        throw new Error("An active fish placement requires an aquarium fish container.");
    }

    if (
        event.clientX < fishContainerRect.left ||
        event.clientX > fishContainerRect.right ||
        event.clientY < fishContainerRect.top ||
        event.clientY > fishContainerRect.bottom
    ) {
        return;
    }

    const source = dragSource;
    const preview = selectedFish;
    const userFishId = source.getAttribute("value");
    const fishId = source.getAttribute("value2");
    const species = source.dataset.species;
    const sprite = source.dataset.sprite;
    if (!species || !sprite) {
        throw new Error("The selected inventory fish is missing its display data.");
    }

    const inventoryImage = source.querySelector("img");
    const fishWidth = species === "Paddlefish" ? 200 : 125;
    const fishHeight = inventoryImage?.naturalWidth
        ? fishWidth * inventoryImage.naturalHeight / inventoryImage.naturalWidth
        : 80;
    const x = Math.max(0, Math.min(
        fishContainer.clientWidth - fishWidth,
        event.clientX - fishContainerRect.left - fishWidth / 2
    ));
    const y = Math.max(0, Math.min(
        fishContainer.clientHeight - fishHeight,
        event.clientY - fishContainerRect.top - fishHeight / 2
    ));
    const aquariumId = aquariumBody?.getAttribute("data-aquarium-id");
    if (!aquariumId) {
        throw new Error("Cannot place a fish because the aquarium ID is missing.");
    }

    fishPlacementInProgress = true;
    try {
        const res = await fetch(`/Aquarium/AddFishToAquarium`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                userFishId: Number(userFishId),
                fishId,
                aquariumId: Number(aquariumId),
                x: Math.round(x),
                y: Math.round(y)
            })
        });
        if (!res.ok) {
            throw new Error(`Failed to place fish: ${res.status}`);
        }
        const placement = await res.json();
        rememberRecentlyPlacedFish(source);

        const placedFish = appendAquariumFish({
            userFishId: Number(userFishId),
            fishId,
            sprite,
            species,
            description: source.dataset.description,
            height: Number(source.dataset.height) || 0,
            width: Number(source.dataset.width) || 0,
            funFacts: JSON.parse(source.dataset.funFacts || "[]"),
            acquiredAt: placement.acquiredAt ?? source.dataset.acquiredAt ?? null,
            isFirstPlaced: placement.isFirstPlaced ?? false
        }, x, y, !document.body.classList.contains("editor-mode"));
        void placedFish.imageLoaded.then(() => {
            const { maxX, maxY } = getFishSwimBounds(fishContainer, placedFish.fish.element);
            placedFish.fish.x = Math.min(maxX, Math.max(0, placedFish.fish.x));
            placedFish.fish.y = Math.min(maxY, Math.max(0, placedFish.fish.y));
            placedFish.fish.element.style.left = `${placedFish.fish.x}px`;
            placedFish.fish.element.style.top = `${placedFish.fish.y}px`;
            placedFish.fish.targetX = randomRange(0, maxX);
            placedFish.fish.targetY = randomRange(0, maxY);
            if (document.body.classList.contains("editor-mode")) {
                placedFish.fish.moving = false;
            } else {
                startAquariumAnimation();
            }
        });
        if (placement.completionPercentage !== 100) {
            playElementsTransitionSound("out");
        }
        preview.remove();
        selectedFish = null;
        dragSource = null;
        void renderInventoryFish();
        if (placement.completionPercentage === 100) {
            aquariumCompletionPending = true;
            showPendingAquariumCompletionPopup();
        }
    } catch (error) {
        console.error("Fish placement failed:", error);
    } finally {
        fishPlacementInProgress = false;
    }
}

function getActiveObjectGrid() {
    const objectLayerValue = document.body.dataset.editorObjectLayer;
    if (objectLayerValue == null || objectLayerValue === "") return null;
    const objectLayer = Number(objectLayerValue);
    if (!Number.isInteger(objectLayer) || objectLayer < 0 || objectLayer > 5) return null;
    return document.querySelector(`.sand-object-grid[data-sand-layer="${objectLayer}"]`);
}

function isObjectAllowedOnGrid(isFloating, grid) {
    if (!(grid instanceof HTMLElement) || !grid.classList.contains("sand-object-grid")) return false;
    return isFloating === (Number(grid.dataset.sandLayer) >= 3);
}

function getObjectGridPlacement(event, grid, dimensions, isFloating) {
    if (!grid || dimensions.height > aquariumObjectGridRows) return null;
    if (!isObjectAllowedOnGrid(isFloating, grid)) return null;

    const rect = grid.getBoundingClientRect();
    const metrics = getAquariumObjectGridMetrics();
    if (!metrics) return null;

    const localX = event.clientX - rect.left - metrics.offsetX;
    const localY = event.clientY - rect.top - metrics.offsetY;
    if (localX < 0 || localX >= metrics.gridWidth
        || localY < 0 || localY >= metrics.gridHeight) return null;

    const pointerGridY = localY / (metrics.cellSize * metrics.rowScale);
    const rowOffset = grid.dataset.gridRegion === "water" ? 0 : aquariumObjectGridSandRowOffset;
    if (pointerGridY < rowOffset || pointerGridY >= rowOffset + aquariumObjectGridRows) return null;
    const pointerGridRow = Math.floor(pointerGridY) - rowOffset;

    return {
        grid,
        gridX: Math.max(0, Math.min(
            aquariumObjectGridColumns - dimensions.width,
            Math.round(localX / metrics.cellSize - dimensions.width / 2)
        )),
        gridY: Math.max(0, Math.min(
            aquariumObjectGridRows - dimensions.height,
            Math.round(pointerGridRow - (dimensions.height - 1) / 2)
        )),
        cellWidth: metrics.cellSize,
        cellHeight: metrics.cellSize * metrics.rowScale,
        rowScale: metrics.rowScale,
        offsetX: metrics.offsetX,
        offsetY: metrics.offsetY,
        rect
    };
}

function updateObjectDragPreview(event) {
    if (!selectedObjectDrag) return;

    const drag = selectedObjectDrag;
    drag.lastPointer = { clientX: event.clientX, clientY: event.clientY };
    const placement = getObjectGridPlacement(event, getActiveObjectGrid(), drag.dimensions, drag.isFloating);
    drag.placement = placement;
    if (!placement) {
        drag.preview.style.left = `${event.clientX}px`;
        drag.preview.style.top = `${event.clientY}px`;
        drag.preview.style.transform = "translate(-50%, -50%)";
        return;
    }

    const rowOffset = placement.grid.dataset.gridRegion === "water" ? 0 : aquariumObjectGridSandRowOffset;
    drag.preview.style.left = `${placement.rect.left + placement.offsetX + placement.gridX * placement.cellWidth}px`;
    drag.preview.style.top = `${placement.rect.top + placement.offsetY + (rowOffset + placement.gridY) * placement.cellHeight}px`;
    drag.preview.style.transform = "none";
}

function persistAquariumObjectPlacement(payload, placedObject, source) {
    pendingObjectPlacementSaves++;
    placedObject.classList.add("is-saving");

    void (async () => {
        try {
            const response = await fetch("/Aquarium/PlaceAquariumObject", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                throw new Error((await response.text()) || `Could not place object (${response.status}).`);
            }
            rememberRecentlyPlacedObject(source);
            if (Array.isArray(inventoryItemsCache)) {
                inventoryItemsCache = inventoryItemsCache.filter(item =>
                    String(item.userItemId) !== String(payload.userItemId)
                );
            }
            renderEditorRecentShortcuts();
        } catch (error) {
            console.error("Aquarium object placement failed.", error);
            showObjectPlacementNotice(error instanceof Error ? error.message : "Could not place object.");
            refreshObjectsAfterPlacementSave = true;
        } finally {
            placedObject.classList.remove("is-saving");
            pendingObjectPlacementSaves--;
            if (pendingObjectPlacementSaves === 0 && refreshObjectsAfterPlacementSave) {
                refreshObjectsAfterPlacementSave = false;
                try {
                    await Promise.all([renderAquariumObjects(), renderInventoryItems()]);
                } catch (error) {
                    console.error("Could not refresh aquarium objects after a failed placement.", error);
                    showObjectPlacementNotice("Could not refresh the aquarium objects. Please reload the page.");
                }
            }
        }
    })();
}

function persistAquariumObjectReturn(payload, source) {
    void (async () => {
        try {
            const response = await fetch("/Aquarium/RemoveAquariumObject", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            if (!response.ok) {
                throw new Error((await response.text()) || `Could not return object (${response.status}).`);
            }
        } catch (error) {
            console.error("Could not return aquarium object to inventory.", error);
            showObjectPlacementNotice(error instanceof Error ? error.message : "Could not return object.");
            try {
                await Promise.all([renderAquariumObjects(), renderInventoryItems()]);
            } catch (refreshError) {
                console.error("Could not refresh aquarium objects after a failed return.", refreshError);
                showObjectPlacementNotice("Could not refresh the aquarium objects. Please reload the page.");
            }
        }
    })();
}

function startObjectDrag(event, source, isPlaced) {
    if (!document.body.classList.contains("editor-mode")) return;

    const grid = getActiveObjectGrid();
    const isFloating = source.dataset.isFloating === "true";
    if (!isPlaced && !isObjectAllowedOnGrid(isFloating, grid)) {
        showObjectPlacementNotice(isFloating
            ? "Floating objects can only be placed in water layers."
            : "Non-floating objects can only be placed in sand layers.");
        return;
    }
    const dimensions = parseItemGridSpace(source.dataset.gridSpace);
    const sprite = source.dataset.sprite;
    if (!grid || !dimensions || !sprite) {
        showObjectPlacementNotice("Select a water or sand layer and a valid object to place it.");
        return;
    }
    if (dimensions.width > aquariumObjectGridColumns || dimensions.height > aquariumObjectGridRows) {
        showObjectPlacementNotice("This object is too large for the selected layer grid.");
        return;
    }
    const metrics = getAquariumObjectGridMetrics();
    if (!metrics) return;

    event.preventDefault();
    const preview = document.createElement("div");
    preview.className = "aquarium-object-drag-preview";
    preview.classList.toggle("is-anchor", /\banchor\b/i.test(source.dataset.name || ""));
    preview.classList.toggle("is-sand-castle", isSandCastle(source.dataset.name));
    if (preview.classList.contains("is-sand-castle")) {
        preview.style.setProperty("--sand-castle-sprite", `url("${sprite}")`);
        preview.dataset.sandLayer = String(grid.dataset.sandLayer);
    }
    preview.style.width = `${metrics.cellSize * dimensions.width}px`;
    preview.style.height = `${metrics.cellSize * dimensions.rowScale * dimensions.height}px`;
    const artCellSize = metrics.artCellSize;
    preview.style.setProperty("--object-grid-image-width", `${artCellSize * dimensions.width}px`);
    preview.style.setProperty("--object-grid-image-height", `${artCellSize * dimensions.height}px`);
    preview.style.setProperty("--object-grid-cell-width", `${metrics.cellSize}px`);
    preview.style.setProperty("--object-grid-cell-height", `${metrics.cellSize}px`);
    preview.style.left = `${event.clientX}px`;
    preview.style.top = `${event.clientY}px`;
    const image = document.createElement("img");
    image.src = sprite;
    image.alt = "";
    preview.appendChild(
        preview.classList.contains("is-sand-castle") ? createSandCastleArt(image) : image
    );
    document.body.appendChild(preview);

    if (isPlaced) source.classList.add("is-moving");
    selectedObjectDrag = { source, preview, dimensions, isPlaced, isFloating };
    playElementsTransitionSound("in");
    const toolbar = document.querySelector("#editorToolbar");
    toolbar?.classList.add("is-object-dragging");
    setObjectDragToolbarTarget(event);
    updateObjectDragPreview(event);
    if (document.querySelector("#editorInventoryPanel")?.classList.contains("is-open")) {
        closeActiveAquariumMenu?.();
    }
}

function setObjectDragToolbarTarget(event) {
    const toolbar = document.querySelector("#editorToolbar");
    if (!toolbar || !selectedObjectDrag) return;

    toolbar.classList.toggle("is-object-drop-target", event.clientX <= toolbar.offsetWidth);
}

async function finishObjectDrag(event) {
    if (!selectedObjectDrag || objectPlacementInProgress) return;

    const drag = selectedObjectDrag;
    setObjectDragToolbarTarget(event);
    const aquariumId = Number(document.body.dataset.aquariumId);
    const userItemId = Number(drag.source.dataset.userItemId || drag.source.getAttribute("value"));
    const toolbar = document.querySelector("#editorToolbar");
    const droppedOnToolbar = drag.isPlaced
        && toolbar?.classList.contains("is-object-drop-target")
        && event.clientX <= toolbar.offsetWidth;

    objectPlacementInProgress = true;
    try {
        if (!Number.isSafeInteger(aquariumId) || !Number.isSafeInteger(userItemId)) {
            throw new Error("The aquarium or object ID is missing.");
        }

        if (droppedOnToolbar) {
            drag.source.remove();
            drag.preview.remove();
            selectedObjectDrag = null;
            const returnedItem = {
                userItemId,
                itemId: drag.source.dataset.itemId,
                sprite: drag.source.dataset.sprite,
                gridSpace: drag.source.dataset.gridSpace,
                name: drag.source.dataset.name,
                isFloating: drag.isFloating
            };
            inventoryItemsCache = [
                ...(Array.isArray(inventoryItemsCache) ? inventoryItemsCache : [])
                    .filter(item => String(item.userItemId) !== String(userItemId)),
                returnedItem
            ];
            rememberRecentlyPlacedObject(drag.source);
            renderEditorRecentShortcuts();
            playElementsTransitionSound("out");
            persistAquariumObjectReturn({ userItemId, aquariumId }, drag.source);
            return;
        }

        const activeGrid = getActiveObjectGrid();
        if (activeGrid && !isObjectAllowedOnGrid(drag.isFloating, activeGrid)) {
            showObjectPlacementNotice(drag.isFloating
                ? "Floating objects can only be placed in water layers."
                : "Non-floating objects can only be placed in sand layers.");
            return;
        }
        const placement = getObjectGridPlacement(event, activeGrid, drag.dimensions, drag.isFloating);
        if (!placement) {
            showObjectPlacementNotice("Objects can only be placed in the active layer's grid.");
            return;
        }

        const rowOffset = placement.grid.dataset.gridRegion === "water" ? 0 : aquariumObjectGridSandRowOffset;
        drag.preview.style.left = `${placement.rect.left + placement.offsetX + placement.gridX * placement.cellWidth}px`;
        drag.preview.style.top = `${placement.rect.top + placement.offsetY + (rowOffset + placement.gridY) * placement.cellHeight}px`;
        drag.preview.style.transform = "none";
        const placedObject = createAquariumObjectElement({
            userItemId,
            itemId: drag.source.dataset.itemId,
            sprite: drag.source.dataset.sprite,
            gridSpace: drag.source.dataset.gridSpace,
            name: drag.source.dataset.name,
            isFloating: drag.isFloating,
            sandLayer: Number(placement.grid.dataset.sandLayer),
            gridX: placement.gridX,
            gridY: placement.gridY
        }, drag.dimensions);
        placedObject.classList.add("is-placement-preview");
        placement.grid.appendChild(placedObject);
        requestAnimationFrame(() => placedObject.classList.remove("is-placement-preview"));
        drag.source.remove();
        drag.preview.remove();
        selectedObjectDrag = null;
        objectPlacementInProgress = false;
        playElementsTransitionSound("out");

        persistAquariumObjectPlacement({
            userItemId,
            aquariumId,
            sandLayer: Number(placement.grid.dataset.sandLayer),
            gridX: placement.gridX,
            gridY: placement.gridY
        }, placedObject, drag.source);

    } catch (error) {
        console.error("Aquarium object placement failed.", error);
        showObjectPlacementNotice(error instanceof Error ? error.message : "Could not place object.");
        await Promise.all([renderAquariumObjects(), renderInventoryItems()]);
    } finally {
        drag.preview.remove();
        drag.source.classList.remove("is-moving");
        if (selectedObjectDrag === drag) selectedObjectDrag = null;
        const toolbar = document.querySelector("#editorToolbar");
        toolbar?.classList.remove("is-object-dragging", "is-object-drop-target");
        objectPlacementInProgress = false;
    }
}

function cancelObjectDrag() {
    if (!selectedObjectDrag) return;
    selectedObjectDrag.preview.remove();
    selectedObjectDrag.source.classList.remove("is-moving");
    selectedObjectDrag = null;
    const toolbar = document.querySelector("#editorToolbar");
    toolbar?.classList.remove("is-object-dragging", "is-object-drop-target");
}

document.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !document.body.classList.contains("editor-mode")) return;
    const grid = getActiveObjectGrid();
    if (!grid) return;

    const gridRect = grid.getBoundingClientRect();
    const metrics = getAquariumObjectGridMetrics();
    if (!metrics) return;
    const localX = event.clientX - gridRect.left - metrics.offsetX;
    const localY = event.clientY - gridRect.top - metrics.offsetY;
    if (localX < 0 || localX >= metrics.gridWidth
        || localY < 0 || localY >= metrics.gridHeight) return;

    const pointerColumn = Math.floor(localX / metrics.cellSize);
    const rowOffset = grid.dataset.gridRegion === "water" ? 0 : aquariumObjectGridSandRowOffset;
    const pointerRow = Math.floor(localY / (metrics.cellSize * metrics.rowScale)) - rowOffset;
    if (pointerColumn < 0 || pointerColumn >= aquariumObjectGridColumns
        || pointerRow < 0 || pointerRow >= aquariumObjectGridRows) return;

    const objects = [...grid.querySelectorAll(".aquarium-object")];
    const objectUnderPointer = objects.reverse().find(object => {
        const dimensions = parseItemGridSpace(object.dataset.gridSpace);
        const gridX = Number(object.dataset.gridX);
        const gridY = Number(object.dataset.gridY);
        return dimensions
            && Number.isInteger(gridX)
            && Number.isInteger(gridY)
            && pointerColumn >= gridX
            && pointerColumn < gridX + dimensions.width
            && pointerRow >= gridY
            && pointerRow < gridY + dimensions.height;
    });
    if (!objectUnderPointer || objectUnderPointer.classList.contains("is-saving")) return;

    event.preventDefault();
    event.stopPropagation();
    startObjectDrag(event, objectUnderPointer, true);
}, true);

document.addEventListener("pointerdown", async event => {
    if (event.button !== 0) return;

    const target = event.target instanceof Element ? event.target : null;
    if (selectedObjectDrag || objectPlacementInProgress) return;
    const inventoryObject = target?.closest(".inventoryObjectGrabbable");
    const placedObject = target?.closest(".aquarium-object");
    if (placedObject?.classList.contains("is-saving")) return;
    if (inventoryObject) {
        if (!selectedFish) startObjectDrag(event, inventoryObject, false);
        return;
    }
    if (placedObject) {
        if (!selectedFish) startObjectDrag(event, placedObject, true);
        return;
    }

    const inventoryPanel = document.querySelector("#editorInventoryPanel");
    const inventoryFish = target?.closest(".inventoryGrabbable");

    if (selectedFish && dragSource?.classList.contains("aquariumGrabbable")) {
        return;
    }

    if (selectedFish && dragSource?.classList.contains("inventoryGrabbable") && !inventoryFish) {
        void placeSelectedInventoryFish(event).catch(error => {
            console.error("Fish placement failed:", error);
        });
        return;
    }

    if (inventoryFish) {
        if (inventorySelectionPending) {
            return;
        }
        inventorySelectionPending = true;
        try {
            await aquariumFishReady;
            if (fishList.length >= 10) {
                showInventoryFishLimitMessage();
                return;
            }
        } catch (error) {
            console.error("Could not check the aquarium fish limit.", error);
            return;
        } finally {
            inventorySelectionPending = false;
        }

        const limitMessage = document.querySelector("#inventoryFishLimitMessage");
        if (limitMessage) {
            hideInventoryFishLimitMessage();
        }
        selectedFish?.remove();
        dragSource = inventoryFish;
        if (inventoryPanel?.classList.contains("is-open")) {
            closeActiveAquariumMenu?.();
        }

    } else if (
        document.body.classList.contains("editor-mode") &&
        document.body.dataset.editorLayerType === "fish" &&
        target?.closest(".aquariumGrabbable")
    ) {
        dragSource = target.closest(".aquariumGrabbable");
        editorToolbar.classList.add("is-fish-drop-target");

    } else {
        return;
    }

    if (dragSource.classList.contains("aquariumGrabbable")) {
        const fish = fishList.find(
            f => f.element === dragSource
        );

        if (fish) {
            fish.moving = false;
        }
    }

    const fishImage = dragSource.querySelector("img, canvas");
    if (!fishImage) {
        dragSource = null;
        throw new Error("Cannot drag a fish because its image is missing.");
    }

    const fishWidthBeforePickup = fishImage.getBoundingClientRect().width;
    const fishTransform = dragSource.style.transform.match(/rotate\(([-\d.]+)deg\)(?:\s+scaleX\(([-\d.]+)\))?/);
    const pickupRotation = fishTransform ? Number(fishTransform[1]) : 0;
    const pickupFlip = fishTransform ? Number(fishTransform[2] ?? 1) : 1;
    const aquariumFish = fishList.find(fish => fish.element === dragSource);
    const fishSpecies = aquariumFish?.species ?? fishImage.alt;

    selectedFish = document.createElement("div");
    selectedFish.className = "fish-drag-preview";
    if (fishSpecies === "Paddlefish") {
        selectedFish.style.width = "300px";
    } else if (fishSpecies === "Butterfly Ray") {
        selectedFish.style.width = "400px";
    }

    let previewImage;
    if (fishImage instanceof HTMLCanvasElement) {
        previewImage = document.createElement("canvas");
        previewImage.width = fishImage.width;
        previewImage.height = fishImage.height;
        const context = previewImage.getContext("2d");
        if (!context) {
            throw new Error("Cannot drag a fish because canvas rendering is unavailable.");
        }
        context.drawImage(fishImage, 0, 0);
        previewImage.style.width = "100%";
        previewImage.style.height = "auto";
    } else {
        previewImage = fishImage.cloneNode(true);
        previewImage.style.removeProperty("width");
    }
    selectedFish.appendChild(previewImage);
    selectedFish.style.transform = `rotate(${pickupRotation}deg) scaleX(${pickupFlip})`;

    document.body.appendChild(selectedFish);

    selectedFish.style.position = "fixed";
    selectedFish.style.pointerEvents = "none";
    selectedFish.style.zIndex = "40";
    const pickupScale = fishWidthBeforePickup / selectedFish.offsetWidth;
    selectedFish.style.transform = `rotate(${pickupRotation}deg) scaleX(${pickupFlip}) scale(${pickupScale})`;
    selectedFish.style.left = `${event.clientX - selectedFish.offsetWidth / 2}px`;
    selectedFish.style.top = `${event.clientY - selectedFish.offsetHeight / 2}px`;

    const preview = selectedFish;
    requestAnimationFrame(() => {
        if (preview.isConnected) {
            preview.style.transform = `rotate(${pickupRotation}deg) scaleX(${pickupFlip}) scale(1)`;
        }
    });

    if (dragSource.classList.contains("aquariumGrabbable")) {
        dragSource.classList.add("is-dragging");
    }

    playElementsTransitionSound("in");
    console.log("Dragging:", dragSource);
});


document.addEventListener("pointermove", event => {
    if (selectedObjectDrag) {
        setObjectDragToolbarTarget(event);
        updateObjectDragPreview(event);
        return;
    }

    if (!selectedFish) {
        return;
    }

    selectedFish.style.left = `${event.clientX - selectedFish.offsetWidth / 2}px`;
    selectedFish.style.top = `${event.clientY - selectedFish.offsetHeight / 2}px`;
});

const aquariumBody = document.querySelector("#aquariumBody");

document.addEventListener("pointerup", async event => {
    if (event.button !== 0) return;
    if (selectedObjectDrag) {
        await finishObjectDrag(event);
        return;
    }
    if (!selectedFish || !dragSource || fishPlacementInProgress) return;

    if (dragSource.classList.contains("inventoryGrabbable")) {
        return;
    }

    const aquariumFish = fishList.find(fish => fish.element === dragSource);

    const editorToolbarRect = editorToolbar.getBoundingClientRect();
    const droppedOnEditorTab = aquariumFish &&
        document.body.classList.contains("editor-mode") &&
        document.body.dataset.editorLayerType === "fish" &&
        event.clientX >= editorToolbarRect.left &&
        event.clientX <= editorToolbarRect.right &&
        event.clientY >= editorToolbarRect.top &&
        event.clientY <= editorToolbarRect.bottom;

    playElementsTransitionSound("out");
    if (!droppedOnEditorTab) {
        if (aquariumFish && document.body.classList.contains("editor-mode")) {
            const fishContainer = document.querySelector("#fishContainer");
            const fishContainerRect = fishContainer?.getBoundingClientRect();
            if (!fishContainer || !fishContainerRect) {
                finishAquariumFishDrag();
                throw new Error("Cannot move a fish because the aquarium fish container is missing.");
            }

            const previousPosition = { x: aquariumFish.x, y: aquariumFish.y };
            const { maxX, maxY } = getFishSwimBounds(fishContainer, aquariumFish.element);
            aquariumFish.x = Math.max(0, Math.min(
                maxX,
                event.clientX - fishContainerRect.left - aquariumFish.element.offsetWidth / 2
            ));
            aquariumFish.y = Math.max(0, Math.min(
                maxY,
                event.clientY - fishContainerRect.top - aquariumFish.element.offsetHeight / 2
            ));
            aquariumFish.targetX = aquariumFish.x;
            aquariumFish.targetY = aquariumFish.y;
            aquariumFish.element.style.left = `${aquariumFish.x}px`;
            aquariumFish.element.style.top = `${aquariumFish.y}px`;
            finishAquariumFishDrag();

            const aquariumId = Number(aquariumBody?.dataset.aquariumId);
            if (!Number.isSafeInteger(aquariumId) || aquariumId <= 0) {
                throw new Error("Cannot move a fish because the aquarium ID is missing.");
            }
            persistAquariumFishPosition(aquariumFish, aquariumId, previousPosition);
            return;
        }
        finishAquariumFishDrag();
        return;
    }

    const aquariumId = aquariumBody?.getAttribute("data-aquarium-id");
    if (!aquariumId) {
        finishAquariumFishDrag();
        throw new Error("Cannot return a fish because the aquarium ID is missing.");
    }

    const preview = selectedFish;
    const fishTransform = preview.style.transform;
    const returnScale = 350;

    aquariumFish.element.classList.remove("is-dragging");
    aquariumFish.element.remove();
    fishList = fishList.filter(fish => fish !== aquariumFish);
    selectedFish = null;
    dragSource = null;
    editorToolbar.classList.remove("is-fish-drop-target");

    const returnAnimation = preview.animate([
        { transform: fishTransform, opacity: 1 },
        { transform: fishTransform.replace(/scale\(([-\d.]+)\)/, "scale(0)"), opacity: 0 }
    ], {
        duration: returnScale,
        easing: "ease-in",
        fill: "forwards"
    });
    await returnAnimation.finished;
    preview.remove();
    void persistFishReturnToInventory(aquariumFish, aquariumId);
});

document.addEventListener("pointercancel", () => {
    cancelObjectDrag();
    if (dragSource?.classList.contains("aquariumGrabbable")) {
        finishAquariumFishDrag();
    }
});

window.addEventListener("blur", () => {
    cancelObjectDrag();
    if (dragSource?.classList.contains("aquariumGrabbable")) {
        finishAquariumFishDrag();
    }
});

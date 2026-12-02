(() => {
function setupCustomScrollbar(
    scrollElement,
    scrollbar,
    shapeElement,
    contentElement,
    observeDetails = false,
    scrollOnWheelOverBar = false
) {
    const hitArea = scrollbar?.querySelector(".task-scrollbar-hit-area");
    const track = scrollbar?.querySelector(".task-scrollbar-track");
    const thumb = scrollbar?.querySelector(".task-scrollbar-thumb");
    if (!(scrollElement instanceof HTMLElement)
        || !(scrollbar instanceof SVGSVGElement)
        || !(shapeElement instanceof HTMLElement)
        || !(contentElement instanceof HTMLElement)
        || !(hitArea instanceof SVGPathElement)
        || !(track instanceof SVGPathElement)
        || !(thumb instanceof SVGPathElement)) {
        return;
    }

    function updateScrollbar() {
        const maxScroll = Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight);
        const scrollRatio = maxScroll > 0
            ? Math.max(0, Math.min(1, scrollElement.scrollTop / maxScroll))
            : 0;
        const trackLength = track.getTotalLength();
        if (trackLength <= 0) return;

        scrollbar.classList.toggle("has-overflow", maxScroll > 0);
        scrollbar.style.visibility = maxScroll > 0 ? "visible" : "hidden";
        if (maxScroll <= 0) return;

        const thumbLength = Math.min(
            trackLength,
            Math.max(trackLength * 0.06, (scrollElement.clientHeight / scrollElement.scrollHeight) * trackLength * 0.7)
        );
        const thumbStart = scrollRatio * (trackLength - thumbLength);
        const sampleCount = Math.max(2, Math.ceil(thumbLength / 1.5));
        const points = [];
        for (let index = 0; index <= sampleCount; index++) {
            const point = track.getPointAtLength(thumbStart + (thumbLength * index) / sampleCount);
            points.push(`${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`);
        }
        thumb.setAttribute("d", points.join(" "));
    }

    function updateScrollbarShape() {
        const height = scrollbar.clientHeight;
        if (height <= 0) return;

        const cornerRadius = Number.parseFloat(getComputedStyle(shapeElement).borderTopRightRadius);
        const cornerPercent = Math.min(50, Math.max(0, (cornerRadius / height) * 100));
        const cornerEnd = Number(cornerPercent.toFixed(2));
        const cornerStart = Number((100 - cornerPercent).toFixed(2));
        const cornerControl = Number((cornerPercent * 0.5523).toFixed(2));
        const path = `M 0 0 C 55 0 100 ${cornerControl} 100 ${cornerEnd} L 100 ${cornerStart} C 100 ${100 - cornerControl} 55 100 0 100`;
        hitArea.setAttribute("d", path);
        track.setAttribute("d", path);
        thumb.setAttribute("d", path);
    }

    let dragStartY = 0;
    let dragStartScrollTop = 0;

    scrollElement.addEventListener("scroll", updateScrollbar, { passive: true });
    if (scrollOnWheelOverBar) {
        scrollbar.addEventListener("wheel", event => {
            if (event.deltaY === 0) return;

            event.preventDefault();
            scrollElement.scrollTop += event.deltaY;
        }, { passive: false });
    }
    window.addEventListener("resize", () => {
        updateScrollbarShape();
        updateScrollbar();
    });
    scrollbar.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;

        const maxScroll = Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight);
        const bounds = scrollbar.getBoundingClientRect();
        if (maxScroll <= 0 || bounds.height <= 0) return;

        event.preventDefault();
        if (event.target !== thumb) {
            const clickRatio = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
            scrollElement.scrollTop = clickRatio * maxScroll;
        }

        dragStartY = event.clientY;
        dragStartScrollTop = scrollElement.scrollTop;
        scrollbar.setPointerCapture(event.pointerId);
    });
    scrollbar.addEventListener("pointermove", event => {
        if (!scrollbar.hasPointerCapture(event.pointerId)) return;

        const maxScroll = Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight);
        const bounds = scrollbar.getBoundingClientRect();
        if (maxScroll <= 0 || bounds.height <= 0) return;

        const scrollDelta = ((event.clientY - dragStartY) / bounds.height) * maxScroll;
        scrollElement.scrollTop = Math.max(0, Math.min(maxScroll, dragStartScrollTop + scrollDelta));
    });

    const mutationObserver = new MutationObserver(updateScrollbar);
    const mutationOptions = {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["hidden"]
    };
    if (observeDetails) {
        mutationOptions.attributeFilter.push("open");
        contentElement.querySelectorAll("details").forEach(details => {
            details.addEventListener("toggle", updateScrollbar);
        });
    }
    mutationObserver.observe(contentElement, mutationOptions);
    const resizeObserver = new ResizeObserver(() => {
        updateScrollbarShape();
        updateScrollbar();
    });
    resizeObserver.observe(scrollElement);
    resizeObserver.observe(contentElement);
    if (observeDetails) {
        contentElement.querySelectorAll("details").forEach(details => resizeObserver.observe(details));
    }
    updateScrollbarShape();
    updateScrollbar();
}

window.setupCustomScrollbar = setupCustomScrollbar;

setupCustomScrollbar(
    document.querySelector("#task-scroll"),
    document.querySelector("#taskScrollScrollbar"),
    document.querySelector(".task-panel"),
    document.querySelector("#task-list")
);
setupCustomScrollbar(
    document.querySelector("#optionsPanel"),
    document.querySelector("#optionsPanelScrollbar"),
    document.querySelector(".task-panel"),
    document.querySelector("#optionsPanel"),
    true
);
setupCustomScrollbar(
    document.querySelector("#setupResultsContent"),
    document.querySelector("#setupResultsScrollbar"),
    document.querySelector(".setup-results-card"),
    document.querySelector("#setupResultsContent"),
    false,
    true
);
setupCustomScrollbar(
    document.querySelector("#inventoryFish"),
    document.querySelector("#editorInventoryFishScrollbar"),
    document.querySelector("#editorInventoryPanel"),
    document.querySelector("#inventoryFish"),
    false,
    true
);
setupCustomScrollbar(
    document.querySelector("#inventoryObjects"),
    document.querySelector("#editorInventoryObjectsScrollbar"),
    document.querySelector("#editorInventoryPanel"),
    document.querySelector("#inventoryObjects"),
    false,
    true
);

const journalEntryText = document.querySelector("#journalEntryText");
const journalEntryScrollbar = document.querySelector("#journalEntryScrollbar");
const journalEntryScrollbarHitArea = journalEntryScrollbar?.querySelector(".journal-entry-scrollbar-hit-area");
const journalEntryScrollbarThumb = journalEntryScrollbar?.querySelector("#journalEntryScrollbarThumb");
if (journalEntryText instanceof HTMLElement
    && journalEntryScrollbar instanceof SVGSVGElement
    && journalEntryScrollbarHitArea instanceof SVGPathElement
    && journalEntryScrollbarThumb instanceof SVGPathElement) {
    function updateJournalEntryScrollbar() {
        const maxScroll = Math.max(0, journalEntryText.scrollHeight - journalEntryText.clientHeight);
        const scrollRatio = maxScroll > 0 ? journalEntryText.scrollTop / maxScroll : 0;
        const thumbLength = maxScroll > 0
            ? Math.max(100, (journalEntryText.clientHeight / journalEntryText.scrollHeight) * 950)
            : 1000;

        journalEntryScrollbar.style.visibility = maxScroll > 0 ? "visible" : "hidden";
        journalEntryScrollbarThumb.setAttribute("stroke-dasharray", `${thumbLength} ${1000 - thumbLength}`);
        journalEntryScrollbarThumb.setAttribute("stroke-dashoffset", String(-scrollRatio * (1000 - thumbLength)));
    }

    let dragStartY = 0;
    let dragStartScrollTop = 0;

    journalEntryText.addEventListener("scroll", updateJournalEntryScrollbar, { passive: true });
    window.addEventListener("resize", updateJournalEntryScrollbar);
    journalEntryScrollbar.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;

        const maxScroll = Math.max(0, journalEntryText.scrollHeight - journalEntryText.clientHeight);
        const bounds = journalEntryScrollbar.getBoundingClientRect();
        if (maxScroll <= 0 || bounds.height <= 0) return;

        event.preventDefault();
        if (event.target !== journalEntryScrollbarThumb) {
            const clickRatio = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
            journalEntryText.scrollTop = clickRatio * maxScroll;
        }

        dragStartY = event.clientY;
        dragStartScrollTop = journalEntryText.scrollTop;
        journalEntryScrollbar.setPointerCapture(event.pointerId);
    });
    journalEntryScrollbar.addEventListener("pointermove", event => {
        if (!journalEntryScrollbar.hasPointerCapture(event.pointerId)) return;

        const maxScroll = Math.max(0, journalEntryText.scrollHeight - journalEntryText.clientHeight);
        const bounds = journalEntryScrollbar.getBoundingClientRect();
        if (maxScroll <= 0 || bounds.height <= 0) return;

        const scrollDelta = ((event.clientY - dragStartY) / bounds.height) * maxScroll;
        journalEntryText.scrollTop = Math.max(0, Math.min(maxScroll, dragStartScrollTop + scrollDelta));
    });

    const journalResizeObserver = new ResizeObserver(updateJournalEntryScrollbar);
    journalResizeObserver.observe(journalEntryText);
    const journalContent = journalEntryText.querySelector("#journalEntryContentDiv");
    if (journalContent) journalResizeObserver.observe(journalContent);
    const journalMutationObserver = new MutationObserver(updateJournalEntryScrollbar);
    journalMutationObserver.observe(journalEntryText, { childList: true, subtree: true, characterData: true });
    updateJournalEntryScrollbar();
}
})();

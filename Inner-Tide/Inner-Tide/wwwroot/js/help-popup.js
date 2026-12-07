window.initializeHelpPopup = function (popup) {
    if (!(popup instanceof HTMLElement)) {
        throw new Error("The Tide Guide popup element is invalid.");
    }

    const closeButton = popup.querySelector("#helpPopupClose");
    const doneButton = popup.querySelector("#helpPopupDone");
    const subtitle = popup.querySelector("#helpPopupSubtitle");
    const content = popup.querySelector("#helpPopupContent");
    const scrollbar = popup.querySelector("#helpPopupScrollbar");
    const card = popup.querySelector(".help-popup-card");
    const sections = [...popup.querySelectorAll("[data-help-page]")];
    const main = document.querySelector("main");
    if (!closeButton || !subtitle || !content || !scrollbar || !card || sections.length === 0) {
        throw new Error("The Tide Guide popup is missing required controls.");
    }
    if (typeof window.setupCustomScrollbar !== "function") {
        throw new Error("The Tide Guide requires the custom scrollbar script.");
    }

    window.setupCustomScrollbar(content, scrollbar, card, content, false, true);

    const pageSubtitles = {
        "auth-login-register": "Login and Register",
        "verify-email": "Verify Email",
        "change-password": "Change Password",
        "aquarium-editor": "Aquarium Editor",
        "aquarium-actions": "Aquarium Actions",
        "aquarium-list": "Aquarium List",
        aquarium: "Aquarium",
        "quiz-question": "Quiz Question",
        "quiz-menu": "Quiz Menu",
        "task-menu": "Task Menu"
    };

    function getActivePage() {
        if (document.body.classList.contains("users-page")) {
            const resetHeading = document.querySelector(".auth-panel h1");
            const heading = resetHeading?.textContent?.trim() ?? "";
            if (/set new password|change password/i.test(heading)) return "change-password";
            if (/verify email|verification code/i.test(heading)) return "verify-email";
            return "auth-login-register";
        }
        if (document.body.classList.contains("aquarium-page")) {
            if (document.body.classList.contains("editor-mode")) return "aquarium-editor";
            if (document.body.classList.contains("aquarium-feeding-mode")) return "aquarium-actions";
            return "aquarium";
        }
        return document.body.classList.contains("question-page")
            ? "quiz-question"
            : document.body.classList.contains("quiz-menu-page")
                ? "quiz-menu"
                : "task-menu";
    }

    function updateGuideContent(activePage = getActivePage()) {
        subtitle.textContent = pageSubtitles[activePage] ?? "Task Menu";
        sections.forEach(section => {
            section.hidden = section.dataset.helpPage !== activePage;
        });
        content.scrollTop = 0;
    }

    let lastFocusedElement = null;
    let mainWasInert = false;
    let closeFallbackTimeout;
    function finishClosing(event) {
        if (event && (event.target !== popup || event.animationName !== "help-popup-overlay-out")) return;

        popup.removeEventListener("animationend", finishClosing);
        window.clearTimeout(closeFallbackTimeout);
        popup.hidden = true;
        popup.classList.remove("is-closing");
        if (main) main.inert = mainWasInert;
        const isVisible = element => element?.isConnected &&
            element.getClientRects().length > 0 &&
            getComputedStyle(element).visibility !== "hidden" &&
            Number(getComputedStyle(element).opacity) > 0;
        const focusTarget = isVisible(lastFocusedElement)
            ? lastFocusedElement
            : [...document.querySelectorAll(".help-button")].find(isVisible);
        focusTarget?.focus();
    }

    function closeHelp() {
        if (popup.hidden || popup.classList.contains("is-closing")) return;

        playAquariumMenuSound(false);
        popup.classList.add("is-closing");
        popup.addEventListener("animationend", finishClosing);
        closeFallbackTimeout = window.setTimeout(() => finishClosing(), 450);
    }

    document.addEventListener("click", event => {
        const button = event.target instanceof Element
            ? event.target.closest(".help-button")
            : null;
        if (!button || !popup.hidden || popup.classList.contains("is-closing")) return;

        playAquariumMenuSound(true);
        lastFocusedElement = button;
        mainWasInert = Boolean(main?.inert);
        updateGuideContent(button.classList.contains("aquarium-selector-help-button")
            ? "aquarium-list"
            : getActivePage());
        popup.hidden = false;
        if (main) main.inert = true;
        closeButton.focus();
    });

    closeButton.addEventListener("click", closeHelp);
    doneButton?.addEventListener("click", closeHelp);
    popup.addEventListener("click", event => {
        if (event.target === popup) closeHelp();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !popup.hidden) closeHelp();
    });
};

async function loadHelpPopup() {
    const host = document.querySelector("#helpPopupHost");
    if (!host) return;

    try {
        const response = await fetch("/help-popup.html");
        if (!response.ok) {
            throw new Error(`Could not load help popup (${response.status}).`);
        }

        const popupDocument = new DOMParser().parseFromString(await response.text(), "text/html");
        const popup = popupDocument.querySelector("#helpPopup");
        if (!popup) {
            throw new Error("The help popup document is missing required content.");
        }

        document.body.append(popup);
        window.initializeHelpPopup(popup);
    } catch (error) {
        console.error("Could not initialize the help popup.", error);
    }
}

void loadHelpPopup();

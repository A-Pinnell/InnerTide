(() => {
    const hiddenNames = [
        "Tarwhine",
        "Ammonite",
        "Longnose Chimaera",
        "Dab",
        "Blobfish",
        "Merluccid Hake",
        "Orbicular Batfish",
        "Sacramento Blackfish",
        "Man-of-War Fish",
        "Bank Sea Bass",
        "Colorado Squawfish",
        "Featherback",
        "Viperfish",
        "Armorhead Catfish",
        "Tigerperch",
        "Mola Mola",
        "Yellowtail Snapper",
        "Oarfish",
        "Sushi Knife",
        "Fingerprint",
        "Snail Shell",
        "Crab Trap",
        "Bucket"
    ];

    function normalizeName(value) {
        return String(value ?? "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, " ")
            .trim();
    }

    const normalizedHiddenNames = new Set(hiddenNames.map(normalizeName));

    function isHiddenName(value) {
        return typeof value === "string" && normalizedHiddenNames.has(normalizeName(value));
    }

    function hasHiddenName(value) {
        if (!value || typeof value !== "object") return false;

        return Object.entries(value).some(([key, entry]) => {
            if (!/^(name|species|title|fishSpecies)$/i.test(key)) return false;
            return isHiddenName(entry);
        });
    }

    function filterHiddenContent(value) {
        if (Array.isArray(value)) {
            return value
                .filter(entry => !hasHiddenName(entry))
                .map(filterHiddenContent);
        }

        if (value && typeof value === "object") {
            return Object.fromEntries(
                Object.entries(value).map(([key, entry]) => [key, filterHiddenContent(entry)])
            );
        }

        return value;
    }

    function hideMatchingDomElements(root = document) {
        if (!root?.querySelectorAll) return;

        const elements = root instanceof Element
            ? [root, ...root.querySelectorAll(
                "[data-name], [data-species], [data-title], [alt], [title], .store-item, .store-product-name"
            )]
            : [...root.querySelectorAll(
            "[data-name], [data-species], [data-title], [alt], [title], .store-item, .store-product-name"
            )];

        elements.forEach(element => {
            const candidates = [
                element.dataset?.name,
                element.dataset?.species,
                element.dataset?.title,
                element.getAttribute?.("alt"),
                element.getAttribute?.("title"),
                element.classList?.contains("store-product-name") ? element.textContent : null
            ];

            if (candidates.some(isHiddenName)) {
                const item = element.closest(".store-item, [data-name], [data-species], .aquariumGrabbable") || element;
                item.hidden = true;
                item.remove();
            }
        });
    }

    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
        const response = await originalFetch(...args);
        const contentType = response.headers.get("content-type") || "";

        if (!response.ok || !contentType.includes("application/json")) {
            return response;
        }

        try {
            const payload = await response.clone().json();
            const filteredPayload = filterHiddenContent(payload);
            return new Response(JSON.stringify(filteredPayload), {
                status: response.status,
                statusText: response.statusText,
                headers: response.headers
            });
        } catch {
            return response;
        }
    };

    window.HiddenContent = Object.freeze({
        hiddenNames,
        isHiddenName,
        filterHiddenContent
    });

    document.addEventListener("DOMContentLoaded", () => {
        hideMatchingDomElements();

        const observer = new MutationObserver(records => {
            records.forEach(record => {
                record.addedNodes.forEach(node => {
                    if (node instanceof Element) {
                        hideMatchingDomElements(node);
                    }
                });
            });
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });
    });
})();

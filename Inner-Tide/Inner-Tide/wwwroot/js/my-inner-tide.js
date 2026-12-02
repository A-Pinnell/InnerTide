const innerTideTaskMenuMusic = document.querySelector("#task-menu-music");
if (innerTideTaskMenuMusic) {
    window.resumeTaskMenuMusicHandoff(innerTideTaskMenuMusic);
}

const innerTideCategories = Array.from(document.querySelectorAll(".setup-results-category[data-category-name]"))
    .map(category => {
        const progress = category.querySelector(".setup-results-progress");
        return {
            name: category.dataset.categoryName,
            value: Number(category.dataset.categoryPercentage),
            previous: progress?.dataset.hasChange === "true"
                ? Number(progress.dataset.previousValue)
                : null
        };
    })
    .filter(category =>
        Number.isFinite(category.value) && category.value >= 0 && category.value <= 100 &&
        (category.previous === null ||
            Number.isFinite(category.previous) && category.previous >= 0 && category.previous <= 100));

function updateGraphChangeLegends(categories) {
    const hasChanges = categories.some(category => category.previous !== null);
    document.querySelectorAll('[data-chart-change-legend="balance"], [data-chart-change-legend="comparison"]').forEach(legend => {
        legend.hidden = !hasChanges;
    });
}

function createSvgElement(tagName, attributes = {}) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tagName);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
    return element;
}

function renderRadarChart(categories) {
    const svg = document.getElementById("inner-tide-radar-chart");
    if (!svg || categories.length < 3) return;

    const centerX = 210;
    const centerY = 180;
    const radius = 118;
    const count = categories.length;
    const angleStep = (Math.PI * 2) / count;

    const pointAt = (index, scale) => {
        const angle = -Math.PI / 2 + index * angleStep;
        return {
            x: centerX + Math.cos(angle) * radius * scale,
            y: centerY + Math.sin(angle) * radius * scale
        };
    };

    [0.25, 0.5, 0.75, 1].forEach(scale => {
        const points = categories.map((_, index) => {
            const point = pointAt(index, scale);
            return `${point.x},${point.y}`;
        }).join(" ");
        svg.appendChild(createSvgElement("polygon", {
            points,
            fill: "none",
            stroke: "rgba(230, 190, 248, .28)",
            "stroke-width": scale === 1 ? "1.5" : "1"
        }));
    });

    categories.forEach((category, index) => {
        const axisPoint = pointAt(index, 1);
        svg.appendChild(createSvgElement("line", {
            x1: centerX,
            y1: centerY,
            x2: axisPoint.x,
            y2: axisPoint.y,
            stroke: "rgba(230, 190, 248, .18)",
            "stroke-width": "1"
        }));

        const labelPoint = pointAt(index, 1.22);
        const label = createSvgElement("text", {
            x: labelPoint.x,
            y: labelPoint.y,
            fill: "rgba(247, 244, 255, .82)",
            "font-size": "10",
            "font-family": "Neuropolx, sans-serif",
            "text-anchor": labelPoint.x < centerX - 12 ? "end" : labelPoint.x > centerX + 12 ? "start" : "middle",
            "dominant-baseline": "middle"
        });
        label.textContent = category.name;
        svg.appendChild(label);
    });

    const dataPoints = categories.map((category, index) => {
        const point = pointAt(index, category.value / 100);
        return `${point.x},${point.y}`;
    }).join(" ");

    svg.appendChild(createSvgElement("polygon", {
        points: dataPoints,
        fill: "rgba(214, 159, 255, .28)",
        stroke: "#d69fff",
        "stroke-width": "3",
        "stroke-linejoin": "round",
        "filter": "drop-shadow(0 0 5px rgba(214,159,255,.7))"
    }));

    const previousCategories = categories.some(category => category.previous !== null);
    if (previousCategories) {
        const previousPoints = categories.map((category, index) => {
            const point = pointAt(index, (category.previous ?? category.value) / 100);
            return `${point.x},${point.y}`;
        }).join(" ");

        svg.appendChild(createSvgElement("polygon", {
            points: previousPoints,
            fill: "none",
            stroke: "#f3c079",
            "stroke-width": "2",
            "stroke-dasharray": "5 4",
            "stroke-linejoin": "round"
        }));

        categories.forEach((category, index) => {
            if (category.previous === null) return;
            const point = pointAt(index, category.previous / 100);
            svg.appendChild(createSvgElement("circle", {
                cx: point.x,
                cy: point.y,
                r: "4",
                fill: "#f3c079",
                stroke: "#39214e",
                "stroke-width": "2"
            }));
        });
    }

    categories.forEach((category, index) => {
        const point = pointAt(index, category.value / 100);
        svg.appendChild(createSvgElement("circle", {
            cx: point.x,
            cy: point.y,
            r: "4",
            fill: "#f1cdff",
            stroke: "#7045a8",
            "stroke-width": "2"
        }));
    });
}

function renderRanking(categories) {
    const ranking = document.getElementById("inner-tide-ranking");
    if (!ranking) return;

    const strongest = [...categories]
        .sort((a, b) => b.value - a.value)
        .slice(0, 5);
    const previousStrongest = [...categories]
        .sort((a, b) => (b.previous ?? b.value) - (a.previous ?? a.value))
        .slice(0, 5);
    const newTopStrength = strongest.find(category =>
        category.previous !== null && !previousStrongest.includes(category));
    const changeLegend = ranking.closest(".setup-results-rank-card")
        ?.querySelector('[data-chart-change-legend="strengths"]');
    if (changeLegend) changeLegend.hidden = !newTopStrength;

    const rankingItems = strongest.map((category, index) => ({
        category,
        rankPosition: index + 1,
        isNewTopStrength: category === newTopStrength
    }));

    ranking.replaceChildren();
    rankingItems.forEach(({ category, rankPosition, isNewTopStrength }) => {
        const row = document.createElement("div");
        row.className = `setup-results-ranking-row${isNewTopStrength ? " updated" : ""}`;

        const heading = document.createElement("div");
        heading.className = "setup-results-ranking-heading";

        const name = document.createElement("span");
        name.className = "setup-results-ranking-label";
        const rank = document.createElement("span");
        rank.className = "setup-results-ranking-number";
        rank.textContent = `${rankPosition}.`;
        name.append(rank, document.createTextNode(` ${category.name}`));
        const value = document.createElement("strong");
        if (!isNewTopStrength) {
            value.textContent = `${category.value}%`;
        } else {
            const difference = category.value - category.previous;
            value.textContent = `${category.previous}% → ${category.value}% (${difference > 0 ? "+" : ""}${difference}%)`;
        }
        heading.append(name, value);

        const track = document.createElement("div");
        track.className = "setup-results-ranking-track";
        const fill = document.createElement("span");
        fill.className = "setup-results-ranking-fill";
        fill.style.width = `${category.value}%`;
        track.appendChild(fill);
        if (isNewTopStrength) {
            const previousMarker = document.createElement("span");
            previousMarker.className = "setup-results-ranking-previous";
            previousMarker.style.left = `${category.previous}%`;
            track.appendChild(previousMarker);
        }

        row.append(heading, track);
        ranking.appendChild(row);
    });
}

function renderCategoryComparison(categories) {
    const comparison = document.getElementById("inner-tide-category-comparison");
    const yAxis = document.getElementById("inner-tide-category-y-axis");
    if (!comparison || !yAxis) return;

    const height = 250;
    const axisWidth = 50;
    const left = 48;
    const right = 18;
    const top = 24;
    const baseline = 185;
    const slotWidth = 88;
    const barWidth = 46;
    const chartWidth = Math.max(
        comparison.parentElement.clientWidth,
        left + categories.length * slotWidth + right
    );
    const plotWidth = chartWidth - left - right;
    const plotHeight = baseline - top;
    const colors = ["#d69fff", "#a86bc9", "#efb0f5", "#8c78d8", "#bd76c7", "#e68ccb"];

    comparison.replaceChildren();
    yAxis.replaceChildren();
    yAxis.setAttribute("viewBox", `0 0 ${axisWidth} ${height}`);
    yAxis.setAttribute("width", String(axisWidth));
    yAxis.setAttribute("height", String(height));
    yAxis.appendChild(createSvgElement("rect", {
        x: 0,
        y: 0,
        width: left,
        height,
        fill: "none"
    }));
    comparison.setAttribute("viewBox", `0 0 ${chartWidth} ${height}`);
    comparison.setAttribute("width", String(chartWidth));
    comparison.setAttribute("height", String(height));
    [0, 20, 40, 60, 80, 100].forEach(value => {
        const y = baseline - (value / 100) * plotHeight;
        comparison.appendChild(createSvgElement("line", {
            x1: left,
            y1: y,
            x2: left + plotWidth,
            y2: y,
            stroke: value === 0 ? "rgba(247, 244, 255, .65)" : "rgba(230, 190, 248, .2)",
            "stroke-width": value === 0 ? "1.5" : "1"
        }));

        const tick = createSvgElement("text", {
            x: left - 10,
            y: y + 4,
            fill: "rgba(247, 244, 255, .72)",
            "font-size": "11",
            "font-family": "Hydration, sans-serif",
            "text-anchor": "end"
        });
        tick.textContent = String(value);
        yAxis.appendChild(tick);
    });

    yAxis.appendChild(createSvgElement("line", {
        x1: left,
        y1: top,
        x2: left,
        y2: baseline,
        stroke: "rgba(247, 244, 255, .65)",
        "stroke-width": "1.5"
    }));

    categories.forEach((category, index) => {
        const centerX = left + index * slotWidth + slotWidth / 2;
        const hasPrevious = category.previous !== null;
        const currentBarHeight = (category.value / 100) * plotHeight;
        const currentBarY = baseline - currentBarHeight;
        const previousBarHeight = hasPrevious ? (category.previous / 100) * plotHeight : 0;
        const previousBarY = baseline - previousBarHeight;
        const displayedBarWidth = hasPrevious ? 22 : barWidth;

        if (hasPrevious) {
            comparison.appendChild(createSvgElement("rect", {
                x: centerX - 25,
                y: previousBarY,
                width: displayedBarWidth,
                height: previousBarHeight,
                rx: "4",
                fill: "#f3c079"
            }));
        }

        comparison.appendChild(createSvgElement("rect", {
            x: hasPrevious ? centerX + 3 : centerX - barWidth / 2,
            y: currentBarY,
            width: displayedBarWidth,
            height: currentBarHeight,
            rx: "4",
            fill: colors[index % colors.length]
        }));

        const valueLabel = createSvgElement("text", {
            x: centerX,
            y: Math.max(top - 3, Math.min(currentBarY, previousBarY) - 7),
            fill: "#fff",
            "font-size": hasPrevious ? "9" : "11",
            "font-family": "Hydration, sans-serif",
            "text-anchor": "middle"
        });
        valueLabel.textContent = hasPrevious
            ? `${category.previous}% → ${category.value}%`
            : `${category.value}%`;
        comparison.appendChild(valueLabel);

        const categoryLabel = createSvgElement("text", {
            x: centerX,
            y: baseline + 18,
            fill: "rgba(247, 244, 255, .82)",
            "font-size": "10",
            "font-family": "Neuropolx, sans-serif",
            "text-anchor": "middle"
        });
        categoryLabel.textContent = category.name;
        comparison.appendChild(categoryLabel);
    });
}

if (innerTideCategories.length > 0) {
    updateGraphChangeLegends(innerTideCategories);
    renderRadarChart(innerTideCategories);
    renderRanking(innerTideCategories);
    renderCategoryComparison(innerTideCategories);
}

const myInnerTide = document.querySelector(".setup-results-my-inner-tide");
const setupResultsClose = myInnerTide
    ?.closest(".setup-results-card")
    ?.querySelector(".setup-results-close");
const setupResultsPage = document.querySelector(".setup-results-page");

if (setupResultsClose && setupResultsPage) {
    setupResultsClose.addEventListener("click", event => {
        if (event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        const destination = new URL(setupResultsClose.href, window.location.href);
        if (/\/quiz(?:\/|$)/i.test(destination.pathname)) {
            sessionStorage.setItem("innerTide.taskToQuizTransition", "true");
        }

        const transitionDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 350;
        setupResultsPage.classList.add("is-leaving");
        window.setTimeout(() => window.location.assign(destination.href), transitionDuration);
    });
}

const taskInnerTideLink = document.querySelector(".task-inner-tide-link");
if (taskInnerTideLink) {
    if (typeof window.startTaskMenuExitTransition !== "function") {
        throw new Error("The My Inner Tide link requires the task menu exit transition.");
    }

    taskInnerTideLink.addEventListener("click", event => {
        if (event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        playSideNavigationSound("right");
        window.startTaskMenuExitTransition(new URL(taskInnerTideLink.href));
    });
}
